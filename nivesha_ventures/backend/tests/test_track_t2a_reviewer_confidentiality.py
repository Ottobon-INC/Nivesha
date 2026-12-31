import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.auth import create_local_token, hash_password
from app.main import app
from app.models.database import Base, get_db
from app.models.models import InvestorMandate, User, UserRole, Venture
from app.services.confidentiality_service import RESTRICTED_REVIEWER_SUBKEYS
from tests.admin_save import save_as_admin

TEST_DATABASE_URL = "sqlite:///:memory:"
test_engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)

_SENTINELS = {
    "internal_notes": "SECRET_MARKER_INTERNAL_NOTES_001",
    "reviewer_notes": "SECRET_MARKER_REVIEWER_NOTES_002",
    "working_papers": "SECRET_MARKER_WORKING_PAPERS_003",
    "restricted_evidence": "SECRET_MARKER_RESTRICTED_EVIDENCE_004",
    "private_notes": "SECRET_MARKER_PRIVATE_NOTES_005",
    "internal_assessment": "SECRET_MARKER_INTERNAL_ASSESSMENT_006",
}


def _hdr(user_id: str, role: str) -> dict:
    return {"Authorization": f"Bearer {create_local_token(user_id, role)}"}


def _collect_restricted_keys(obj) -> list[str]:
    found: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if str(k).strip().lower() in RESTRICTED_REVIEWER_SUBKEYS:
                found.append(str(k))
            found.extend(_collect_restricted_keys(v))
    elif isinstance(obj, list):
        for item in obj:
            found.extend(_collect_restricted_keys(item))
    return found


@pytest.fixture
def rev_conf_client():
    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    prev_override = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override_get_db
    Base.metadata.create_all(bind=test_engine)

    db = TestingSessionLocal()
    try:
        pw = hash_password("password123")
        db.add_all([
            User(
                id="usr-t2a-founder-owner",
                email="founder.owner@nivesha.in",
                password_hash=pw,
                full_name="Owner Founder",
                role=UserRole.FOUNDER,
                firm_or_company="Target Studios",
            ),
            User(
                id="usr-t2a-founder-other",
                email="founder.other@nivesha.in",
                password_hash=pw,
                full_name="Other Founder",
                role=UserRole.FOUNDER,
                firm_or_company="Unrelated Venture Co",
            ),
            User(
                id="usr-t2a-investor",
                email="investor.t2a@nivesha.in",
                password_hash=pw,
                full_name="Track T Investor",
                role=UserRole.INVESTOR,
                firm_or_company="Peak Capital",
            ),
            User(
                id="usr-t2a-reviewer",
                email="reviewer.t2a@nivesha.in",
                password_hash=pw,
                full_name="Platform Reviewer",
                role=UserRole.REVIEWER,
                firm_or_company="Nivesha Desk",
            ),
            InvestorMandate(
                id="mand-t2a-1",
                investor_id="usr-t2a-investor",
                firm_name="Peak Capital",
                target_sectors=["Media & Film"],
                target_stages=["PRE_PRODUCTION"],
                locations=["Hyderabad"],
                ticket_min=2500000,
                ticket_max=10000000,
            ),
        ])
        db.commit()
    finally:
        db.close()

    try:
        yield TestClient(app)
    finally:
        Base.metadata.drop_all(bind=test_engine)
        if prev_override is not None:
            app.dependency_overrides[get_db] = prev_override
        else:
            app.dependency_overrides.pop(get_db, None)


def _create_venture_with_restricted_findings(client: TestClient) -> str:
    f_hdr = _hdr("usr-t2a-founder-owner", "FOUNDER")
    payload = {
        "company_name": "Vayuputra Test Production",
        "tag_line": "Feature film production slate",
        "business_context": "Post-consent project details.",
        "sector": "Media & Film",
        "location": "Hyderabad",
        "stage": "PRE_PRODUCTION",
        "capital_target": 10000000,
        "ticket_min": 2500000,
        "ticket_max": 5000000,
        "proposed_arrangement": "FRACTIONAL_EQUITY_UNITS",
        "operating_track_record": {
            "annual_financials": [
                {
                    "period": "FY24-25",
                    "period_type": "FULL_FY",
                    "revenue_inr": {"status": "PROVIDED", "value": 10000000, "confidentiality": "AUTHORIZED_INVESTOR"},
                    "ebitda_inr": {"status": "PROVIDED", "value": 2500000, "confidentiality": "AUTHORIZED_INVESTOR"},
                    "net_profit_inr": {"status": "PROVIDED", "value": 1200000, "confidentiality": "POST_CONSENT"},
                }
            ],
            "current_position": {
                "total_debt_inr": {"status": "PROVIDED", "value": 2000000, "confidentiality": "POST_CONSENT"},
            },
        },
        "custom_answers": {
            "entity_metadata": {
                "cin_llpin": "U92100TG2020PTC999999",
                "gstin": "36AABCU9603R1ZN",
            }
        },
        "venture_story": {
            "governance_risk_exit": {
                "legal_disputes": {
                    "pending_litigation": True,
                    "details": "POST_CONSENT_ARBITRATION_DETAIL_XYZ",
                }
            }
        },
    }
    resp = client.post("/api/ventures", json=payload, headers=f_hdr)
    assert resp.status_code == 201, resp.text
    vid = resp.json()["id"]

    # Persist reviewer findings directly on the Venture row containing all 6
    # RESTRICTED_REVIEWER_SUBKEYS at top level, nested dicts, and inside lists.
    db = TestingSessionLocal()
    try:
        venture = db.query(Venture).filter(Venture.id == vid).first()
        assert venture is not None
        venture.due_diligence_findings = {
            "internal_notes": _SENTINELS["internal_notes"],
            "private_notes": [_SENTINELS["private_notes"]],
            "financials": {
                "status": "VERIFIED",
                "finding": "Public reviewer summary.",
                "reviewer_notes": _SENTINELS["reviewer_notes"],
                "working_papers": {"doc_id": "WP-99", "summary": _SENTINELS["working_papers"]},
            },
            "legal_compliance": {
                "status": "PARTLY_VERIFIED",
                "finding": "Filings checked.",
                "audit_trail": [
                    {
                        "restricted_evidence": _SENTINELS["restricted_evidence"],
                        "nested": {"internal_assessment": _SENTINELS["internal_assessment"]},
                    }
                ],
            },
        }
        db.commit()
    finally:
        db.close()

    return vid


def test_reviewer_confidentiality_and_recursive_subkey_stripping(rev_conf_client: TestClient):
    vid = _create_venture_with_restricted_findings(rev_conf_client)
    inv_hdr = _hdr("usr-t2a-investor", "INVESTOR")
    f_owner_hdr = _hdr("usr-t2a-founder-owner", "FOUNDER")
    f_other_hdr = _hdr("usr-t2a-founder-other", "FOUNDER")
    rev_hdr = _hdr("usr-t2a-reviewer", "REVIEWER")

    # A reviewer finishes checking the venture before investors can see it
    published = save_as_admin(
        rev_conf_client,
        f"/api/ventures/{vid}",
        json={"verification_status": "PARTIALLY_VERIFIED"},
        headers=rev_hdr,
    )
    assert published.status_code == 200

    # 1. Investor BEFORE 3-party consent: POST_CONSENT redacted & zero restricted subkeys at any depth
    pre_resp = rev_conf_client.get(f"/api/ventures/{vid}", headers=inv_hdr)
    assert pre_resp.status_code == 200
    pre = pre_resp.json()
    assert pre["custom_answers"]["entity_metadata"]["cin_llpin"] is None
    assert pre["custom_answers"]["entity_metadata"]["cin_llpin_redacted"] is True
    assert pre["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["status"] == "REDACTED_PRE_CONSENT"
    assert pre["venture_story"]["governance_risk_exit"]["legal_disputes"]["details"] is None
    assert _collect_restricted_keys(pre["due_diligence_findings"]) == []
    pre_text = str(pre["due_diligence_findings"])
    for marker in _SENTINELS.values():
        assert marker not in pre_text

    # Complete 3-party consent (investor -> founder -> reviewer)
    conn_req = rev_conf_client.post("/api/connections/request", json={"venture_id": vid}, headers=inv_hdr)
    assert conn_req.status_code == 200
    cid = conn_req.json()["id"]
    fc = rev_conf_client.post(f"/api/connections/{cid}/consent", json={"consent": True}, headers=f_owner_hdr)
    assert fc.status_code == 200
    rc = rev_conf_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=rev_hdr)
    assert rc.status_code == 200
    assert rc.json()["reviewer_approved"] is True

    # 2. Investor AFTER 3-party consent: POST_CONSENT visible, restricted reviewer subkeys STILL absent at any depth
    post_resp = rev_conf_client.get(f"/api/ventures/{vid}", headers=inv_hdr)
    assert post_resp.status_code == 200
    post = post_resp.json()
    assert post["custom_answers"]["entity_metadata"]["cin_llpin"] == "U92100TG2020PTC999999"
    assert post["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["value"] == 1200000
    assert post["venture_story"]["governance_risk_exit"]["legal_disputes"]["details"] == "POST_CONSENT_ARBITRATION_DETAIL_XYZ"
    assert _collect_restricted_keys(post["due_diligence_findings"]) == []
    post_text = str(post["due_diligence_findings"])
    for marker in _SENTINELS.values():
        assert marker not in post_text

    # 3. Reviewer role: ALL 6 restricted subkeys and markers ARE present (confirms fixture has real data)
    rev_resp = rev_conf_client.get(f"/api/ventures/{vid}", headers=rev_hdr)
    assert rev_resp.status_code == 200
    rev_findings = rev_resp.json()["due_diligence_findings"]
    found_keys = set(_collect_restricted_keys(rev_findings))
    assert found_keys == set(RESTRICTED_REVIEWER_SUBKEYS)
    rev_text = str(rev_findings)
    for marker in _SENTINELS.values():
        assert marker in rev_text

    # 4a. Founder of another venture: POST_CONSENT redacted & restricted reviewer subkeys stripped
    other_resp = rev_conf_client.get(f"/api/ventures/{vid}", headers=f_other_hdr)
    assert other_resp.status_code == 200
    other = other_resp.json()
    assert other["custom_answers"]["entity_metadata"]["cin_llpin"] is None
    assert other["custom_answers"]["entity_metadata"]["cin_llpin_redacted"] is True
    assert other["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["status"] == "REDACTED_PRE_CONSENT"
    assert _collect_restricted_keys(other["due_diligence_findings"]) == []
    other_text = str(other["due_diligence_findings"])
    for marker in _SENTINELS.values():
        assert marker not in other_text

    # 4b. Unauthenticated caller: rejected with 401 Unauthorized
    unauth_resp = rev_conf_client.get(f"/api/ventures/{vid}")
    assert unauth_resp.status_code == 401
