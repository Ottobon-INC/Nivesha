import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.auth import create_local_token, hash_password
from app.main import app
from app.models.database import Base, get_db
from app.models.models import (
    Connection,
    ConnectionStatus,
    InvestorMandate,
    MatchCase,
    MatchOutcome,
    ReviewStage,
    User,
    UserRole,
    Venture,
    VerificationStatus,
)
from app.services.ai_service import AIAssistantService
from tests.admin_save import save_as_admin

TEST_DATABASE_URL = "sqlite:///:memory:"
test_engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture
def investor_pdp_client():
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
                id="usr-inv-pdp-founder",
                email="founder.pdp@nivesha.in",
                password_hash=pw,
                full_name="PDP Founder",
                role=UserRole.FOUNDER,
                firm_or_company="Deccan Precision Works",
            ),
            User(
                id="usr-inv-pdp-investor",
                email="investor.pdp@nivesha.in",
                password_hash=pw,
                full_name="PDP Investor",
                role=UserRole.INVESTOR,
                firm_or_company="Horizon Syndicate",
            ),
            User(
                id="usr-inv-pdp-reviewer",
                email="reviewer.pdp@nivesha.in",
                password_hash=pw,
                full_name="PDP Reviewer",
                role=UserRole.REVIEWER,
                firm_or_company="Nivesha Ventures",
            ),
            InvestorMandate(
                id="mand-inv-pdp-1",
                investor_id="usr-inv-pdp-investor",
                firm_name="Horizon Syndicate",
                target_sectors=["Manufacturing / Industrial"],
                target_stages=["ESTABLISHED_OPERATING"],
                locations=["Pune"],
                ticket_min=500000,
                ticket_max=5000000,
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


def _hdr(user_id: str, role: str) -> dict:
    return {"Authorization": f"Bearer {create_local_token(user_id, role)}"}


def _create_rich_venture(client: TestClient) -> dict:
    f_hdr = _hdr("usr-inv-pdp-founder", "FOUNDER")
    payload = {
        "company_name": "Deccan Precision Works",
        "tag_line": "High-tolerance CNC assemblies",
        "business_context": "Secret supplier expansion context for connected investors.",
        "sector": "MANUFACTURING_DEBT",
        "location": "Pune",
        "stage": "ESTABLISHED_OPERATING",
        "capital_target": 5000000,
        "ticket_min": 500000,
        "ticket_max": 2500000,
        "proposed_arrangement": "DEBT",
        "operating_track_record": {
            "annual_financials": [
                {
                    "period": "FY23-24",
                    "period_type": "FULL_FY",
                    "period_end": "2024-03-31",
                    "revenue_inr": {"status": "PROVIDED", "value": 8000000, "confidentiality": "AUTHORIZED_INVESTOR"},
                    "ebitda_inr": {"status": "PROVIDED", "value": 1600000, "confidentiality": "AUTHORIZED_INVESTOR"},
                },
                {
                    "period": "FY24-25",
                    "period_type": "FULL_FY",
                    "period_end": "2025-03-31",
                    "revenue_inr": {"status": "PROVIDED", "value": 10000000, "confidentiality": "AUTHORIZED_INVESTOR"},
                    "ebitda_inr": {"status": "PROVIDED", "value": 2500000, "confidentiality": "AUTHORIZED_INVESTOR"},
                    "net_profit_inr": {"status": "PROVIDED", "value": 1200000, "confidentiality": "POST_CONSENT"},
                    "operating_cash_flow_inr": {"status": "PROVIDED", "value": 1450000, "confidentiality": "POST_CONSENT"},
                },
            ],
            "current_position": {
                "as_of_date": "2025-03-31",
                "total_debt_inr": {"status": "PROVIDED", "value": 3000000, "confidentiality": "POST_CONSENT"},
                "shareholders_equity_inr": {"status": "PROVIDED", "value": 6000000, "confidentiality": "POST_CONSENT"},
                "current_assets_inr": {"status": "PROVIDED", "value": 4500000, "confidentiality": "POST_CONSENT"},
                "current_liabilities_inr": {"status": "PROVIDED", "value": 1500000, "confidentiality": "POST_CONSENT"},
                "contingent_liabilities": {
                    "has_contingent_liabilities": True,
                    "amount_inr": {"status": "PROVIDED", "value": 400000, "confidentiality": "POST_CONSENT"},
                    "description": "Confidential bank guarantee dispute #BG-99",
                },
                "scheduled_debt_repayments": {"status": "NOT_APPLICABLE"},
            },
        },
        "arrangement_details": {
            "capital_and_valuation": {
                "capital_secured_inr": {"status": "PROVIDED", "value": 1000000, "confidentiality": "AUTHORIZED_INVESTOR"},
            }
        },
        "continuity_plan": {
            "founder_governance": {
                "personal_capital_invested_inr": {"status": "PROVIDED", "value": 2000000, "confidentiality": "POST_CONSENT"},
                "founder_ownership_pct": 80.0,
            }
        },
        "venture_story": {
            "governance_risk_exit": {
                "legal_disputes": {
                    "pending_litigation": True,
                    "details": "Private arbitration claim ARB-2025-441 against vendor",
                }
            }
        },
        "custom_answers": {
            "entity_metadata": {
                "legal_entity_type": "Private Limited",
                "incorporation_year": 2019,
                "cin_llpin": "U29100PN2019PTC123456",
                "gstin": "27AABCU9603R1ZM",
            },
            "founder_evidence": {
                "claims": [
                    {
                        "claim_id": "clm-pub",
                        "label": "ISO-9001 Certificate",
                        "note": "Active certification through 2027",
                        "source": "TUV Cert",
                        "confidentiality_level": "AUTHORIZED_INVESTOR",
                        "submission_status": "SUBMITTED",
                    },
                    {
                        "claim_id": "clm-post",
                        "label": "HDFC Bank Statement Summary",
                        "note": "Secret account 004219881 inflow log",
                        "source": "HDFC Statement",
                        "confidentiality_level": "POST_CONSENT",
                        "submission_status": "PENDING_EVIDENCE",
                    },
                    {
                        "claim_id": "clm-rev",
                        "label": "Internal Reviewer Audit Memo",
                        "note": "Reviewer-only compliance note",
                        "source": "Internal Desk",
                        "confidentiality_level": "RESTRICTED_REVIEWER",
                        "submission_status": "SUBMITTED",
                    },
                ]
            },
        },
    }
    resp = client.post("/api/ventures", json=payload, headers=f_hdr)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_pdp_pii_and_post_consent_redaction_until_three_party_approval(investor_pdp_client):
    v = _create_rich_venture(investor_pdp_client)
    vid = v["id"]
    inv_hdr = _hdr("usr-inv-pdp-investor", "INVESTOR")
    f_hdr = _hdr("usr-inv-pdp-founder", "FOUNDER")
    rev_hdr = _hdr("usr-inv-pdp-reviewer", "REVIEWER")

    # 0. Under review: hidden from an investor who is not connected
    assert investor_pdp_client.get(f"/api/ventures/{vid}", headers=inv_hdr).status_code == 403
    # A reviewer finishes checking the venture before investors can see it
    published = save_as_admin(
        investor_pdp_client,
        f"/api/ventures/{vid}",
        json={"verification_status": "PARTIALLY_VERIFIED"},
        headers=rev_hdr,
    )
    assert published.status_code == 200

    # 1. Pre-consent investor sees AUTHORIZED_INVESTOR metrics but POST_CONSENT & PII are redacted
    pre = investor_pdp_client.get(f"/api/ventures/{vid}", headers=inv_hdr)
    assert pre.status_code == 200
    pre_data = pre.json()

    # Calculated metrics status fidelity
    calcs = pre_data["calculated_metrics"]["metrics"]
    assert calcs["ebitda_margin_pct"]["status"] == "COMPUTED"
    assert calcs["ebitda_margin_pct"]["value"] == "25.00"
    assert calcs["remaining_capital_requirement_inr"]["status"] == "COMPUTED"
    assert calcs["remaining_capital_requirement_inr"]["value"] == "4000000.00"
    assert calcs["dscr"]["status"] == "REDACTED_PRE_CONSENT"
    assert calcs["dscr"]["value"] is None
    assert calcs["net_profit_margin_pct"]["status"] == "REDACTED_PRE_CONSENT"
    assert calcs["net_profit_margin_pct"]["value"] is None
    assert calcs["debt_to_equity_ratio"]["status"] == "REDACTED_PRE_CONSENT"
    assert calcs["debt_to_equity_ratio"]["value"] is None

    # PII & POST_CONSENT raw disclosures redacted
    meta = pre_data["custom_answers"]["entity_metadata"]
    assert meta["cin_llpin"] is None
    assert meta["cin_llpin_redacted"] is True
    assert meta["gstin"] is None
    assert meta["gstin_redacted"] is True

    fy25 = pre_data["operating_track_record"]["annual_financials"][1]
    assert fy25["revenue_inr"]["value"] == 10000000
    assert fy25["net_profit_inr"]["status"] == "REDACTED_PRE_CONSENT"
    assert fy25["net_profit_inr"]["value"] is None
    assert fy25["operating_cash_flow_inr"]["status"] == "REDACTED_PRE_CONSENT"
    assert fy25["operating_cash_flow_inr"]["value"] is None

    pos = pre_data["operating_track_record"]["current_position"]
    assert pos["total_debt_inr"]["status"] == "REDACTED_PRE_CONSENT"
    assert pos["total_debt_inr"]["value"] is None
    assert pos["contingent_liabilities"]["description"] == "Disclosed post-consent."

    legal = pre_data["venture_story"]["governance_risk_exit"]["legal_disputes"]
    assert legal["pending_litigation"] is True
    assert legal["details"] is None
    assert legal["details_redacted"] is True

    # Claims separated from reviewer findings and confidential claims redacted
    assert pre_data["due_diligence_findings"] == {}
    claims = pre_data["custom_answers"]["founder_evidence"]["claims"]
    assert claims[0]["submission_status"] == "SUBMITTED"
    assert claims[0]["note"] == "Active certification through 2027"
    assert claims[1]["submission_status"] == "REDACTED_PRE_CONSENT"
    assert claims[1]["redacted"] is True
    assert "004219881" not in (claims[1].get("note") or "")
    assert claims[2]["submission_status"] == "REDACTED_PRE_CONSENT"
    assert claims[2]["redacted"] is True

    # 2. Request connection + founder consent (WITHOUT reviewer_approved) -> STILL redacted
    req = investor_pdp_client.post("/api/connections/request", json={"venture_id": vid}, headers=inv_hdr)
    assert req.status_code == 200
    cid = req.json()["id"]
    fc = investor_pdp_client.post(f"/api/connections/{cid}/consent", json={"consent": True}, headers=f_hdr)
    assert fc.status_code == 200
    assert fc.json()["reviewer_approved"] is False

    still_locked = investor_pdp_client.get(f"/api/ventures/{vid}", headers=inv_hdr).json()
    assert still_locked["custom_answers"]["entity_metadata"]["cin_llpin"] is None
    assert still_locked["calculated_metrics"]["metrics"]["net_profit_margin_pct"]["status"] == "REDACTED_PRE_CONSENT"

    # 3. Reviewer approves -> POST_CONSENT unlocks, while RESTRICTED_REVIEWER remains redacted for Investor
    rc = investor_pdp_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=rev_hdr)
    assert rc.status_code == 200
    assert rc.json()["status"] == "CONNECTED"
    assert rc.json()["reviewer_approved"] is True

    post = investor_pdp_client.get(f"/api/ventures/{vid}", headers=inv_hdr).json()
    assert post["custom_answers"]["entity_metadata"]["cin_llpin"] == "U29100PN2019PTC123456"
    assert post["custom_answers"]["entity_metadata"]["gstin"] == "27AABCU9603R1ZM"
    assert post["operating_track_record"]["annual_financials"][1]["net_profit_inr"]["value"] == 1200000
    assert post["venture_story"]["governance_risk_exit"]["legal_disputes"]["details"] == "Private arbitration claim ARB-2025-441 against vendor"
    assert post["calculated_metrics"]["metrics"]["net_profit_margin_pct"]["status"] == "COMPUTED"
    assert post["calculated_metrics"]["metrics"]["net_profit_margin_pct"]["value"] == "12.00"
    assert post["calculated_metrics"]["metrics"]["debt_to_equity_ratio"]["value"] == "0.50"
    assert post["calculated_metrics"]["metrics"]["dscr"]["status"] == "NOT_APPLICABLE"
    assert post["calculated_metrics"]["metrics"]["dscr"]["value"] is None

    post_claims = post["custom_answers"]["founder_evidence"]["claims"]
    assert post_claims[1]["submission_status"] == "PENDING_EVIDENCE"
    assert post_claims[1]["note"] == "Secret account 004219881 inflow log"
    # RESTRICTED_REVIEWER claim MUST stay redacted for investor even after connection approval
    assert post_claims[2]["redacted"] is True
    assert post_claims[2]["submission_status"] == "REDACTED_PRE_CONSENT"

    # 4. Material edit by founder invalidates connection approval and immediately re-locks disclosures
    patch_resp = investor_pdp_client.patch(f"/api/ventures/{vid}", json={"capital_target": 5500000}, headers=f_hdr)
    assert patch_resp.status_code == 200
    # Back under review: hidden until a reviewer publishes the edited venture again, and then still redacted
    assert investor_pdp_client.get(f"/api/ventures/{vid}", headers=inv_hdr).status_code == 403
    save_as_admin(
        investor_pdp_client,
        f"/api/ventures/{vid}", json={"verification_status": "PARTIALLY_VERIFIED"}, headers=rev_hdr
    )
    relocked = investor_pdp_client.get(f"/api/ventures/{vid}", headers=inv_hdr).json()
    assert relocked["custom_answers"]["entity_metadata"]["cin_llpin"] is None
    assert relocked["calculated_metrics"]["metrics"]["net_profit_margin_pct"]["status"] == "REDACTED_PRE_CONSENT"


def test_ai_grounding_requires_three_party_consent_and_redacts_private_fields(investor_pdp_client, monkeypatch):
    monkeypatch.delenv("NIVESHA_DILIGENCE_ASSISTANT_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    v = _create_rich_venture(investor_pdp_client)
    vid = v["id"]
    f_hdr = _hdr("usr-inv-pdp-founder", "FOUNDER")
    # A reviewer finishes checking the venture before investors can see it
    published = save_as_admin(
        investor_pdp_client,
        f"/api/ventures/{vid}",
        json={"verification_status": "PARTIALLY_VERIFIED"},
        headers=_hdr("usr-inv-pdp-reviewer", "REVIEWER"),
    )
    assert published.status_code == 200

    # Also create a DRAFT venture to ensure Investor AI context excludes drafts
    draft_resp = investor_pdp_client.post(
        "/api/ventures",
        json={
            "company_name": "Stealth AI Draft Venture",
            "tag_line": "Draft hidden",
            "business_context": "Draft hidden context",
            "sector": "MANUFACTURING",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 2000000,
            "verification_status": "DRAFT",
        },
        headers=f_hdr,
    )
    assert draft_resp.status_code == 201
    draft_id = draft_resp.json()["id"]

    db = TestingSessionLocal()
    try:
        inv_user = db.query(User).filter(User.id == "usr-inv-pdp-investor").first()

        # 1. Corrupt/stale connection: status=CONNECTED but reviewer_approved=False -> MUST NOT grant private access
        stale_conn = Connection(
            id="conn-ai-stale",
            venture_id=vid,
            investor_id=inv_user.id,
            status=ConnectionStatus.CONNECTED,
            requested_by=UserRole.INVESTOR,
            investor_consent=True,
            founder_consent=True,
            reviewer_approved=False,
        )
        draft_mc = MatchCase(
            id="mc-ai-draft",
            venture_id=draft_id,
            mandate_id="mand-inv-pdp-1",
            venture_version=1,
            mandate_version=1,
            outcome=MatchOutcome.POTENTIALLY_SUITABLE,
            review_stage=ReviewStage.AWAITING_REVIEW,
        )
        db.add_all([stale_conn, draft_mc])
        db.commit()

        ctx_unapproved = AIAssistantService._retrieve_authorized_context(db, inv_user, "Deccan Precision", vid)
        assert draft_id not in ctx_unapproved["authorized_venture_ids"]
        assert all(mc["venture_id"] != draft_id for mc in ctx_unapproved["match_cases"])

        v_ctx = next(item for item in ctx_unapproved["authorized_ventures"] if item["id"] == vid)
        assert "business_context" not in v_ctx
        assert "continuity_plan" not in v_ctx
        assert v_ctx["entity_metadata"]["cin_llpin"] is None
        assert v_ctx["entity_metadata"]["gstin"] is None
        assert v_ctx["governance_risk_exit"]["legal_disputes"]["details"] is None
        assert v_ctx["calculated_metrics"]["net_profit_margin_pct"]["status"] == "REDACTED_PRE_CONSENT"
        assert v_ctx["calculated_metrics"]["net_profit_margin_pct"]["value"] is None
        assert v_ctx["founder_evidence_claims"][1]["redacted"] is True

        prompt_unapproved = AIAssistantService._build_system_prompt("INVESTOR", ctx_unapproved)
        assert "U29100PN2019PTC123456" not in prompt_unapproved
        assert "27AABCU9603R1ZM" not in prompt_unapproved
        assert "ARB-2025-441" not in prompt_unapproved
        assert "004219881" not in prompt_unapproved
        assert "Reviewer-only compliance note" not in prompt_unapproved

        # 2. Approve reviewer gate -> POST_CONSENT unlocks, RESTRICTED_REVIEWER stays redacted
        stale_conn.reviewer_approved = True
        db.commit()

        ctx_approved = AIAssistantService._retrieve_authorized_context(db, inv_user, "Deccan Precision", vid)
        v_ctx_ok = next(item for item in ctx_approved["authorized_ventures"] if item["id"] == vid)
        assert v_ctx_ok["entity_metadata"]["cin_llpin"] == "U29100PN2019PTC123456"
        assert v_ctx_ok["governance_risk_exit"]["legal_disputes"]["details"] == "Private arbitration claim ARB-2025-441 against vendor"
        assert v_ctx_ok["calculated_metrics"]["net_profit_margin_pct"]["status"] == "COMPUTED"
        assert v_ctx_ok["founder_evidence_claims"][1]["note"] == "Secret account 004219881 inflow log"
        assert v_ctx_ok["founder_evidence_claims"][2]["redacted"] is True
        prompt_approved = AIAssistantService._build_system_prompt("INVESTOR", ctx_approved)
        assert "Reviewer-only compliance note" not in prompt_approved
    finally:
        db.close()

    # 3. Material edit resets reviewer_approved -> AI chat immediately re-redacts
    patch_resp = investor_pdp_client.patch(f"/api/ventures/{vid}", json={"capital_target": 6000000}, headers=f_hdr)
    assert patch_resp.status_code == 200

    db = TestingSessionLocal()
    try:
        inv_user = db.query(User).filter(User.id == "usr-inv-pdp-investor").first()
        ctx_after_edit = AIAssistantService._retrieve_authorized_context(db, inv_user, "Deccan Precision", vid)
        assert vid not in ctx_after_edit["authorized_venture_ids"]  # under review again: not in the chat at all

        db.query(Venture).filter(Venture.id == vid).update(
            {"verification_status": VerificationStatus.PARTIALLY_VERIFIED}
        )
        db.commit()
        ctx_after_edit = AIAssistantService._retrieve_authorized_context(db, inv_user, "Deccan Precision", vid)
        v_ctx_after = next(item for item in ctx_after_edit["authorized_ventures"] if item["id"] == vid)
        assert "business_context" not in v_ctx_after
        assert v_ctx_after["entity_metadata"]["cin_llpin"] is None
        assert v_ctx_after["calculated_metrics"]["net_profit_margin_pct"]["status"] == "REDACTED_PRE_CONSENT"
    finally:
        db.close()
