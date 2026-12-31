import json
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from fastapi import HTTPException
import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.onboarding import (
    ANALYZE_RATE_LIMIT_MAX_REQUESTS,
    ANALYZE_RATE_LIMIT_WINDOW_SECONDS,
    _ANALYZE_MAX_TRACKED_KEYS,
    _analyze_rate_buckets,
    _enforce_analyze_rate_limit,
    reset_analyze_rate_limits,
)
from app.services.financial_metrics_service import (
    parse_experience_years_input,
    parse_non_negative_percentage,
    parse_positive_finite_inr,
)
from app.api.auth import create_local_token, hash_password
from app.main import app
from app.models.database import Base, get_db
from tests.admin_save import save_as_admin
from app.models.models import (
    AppointmentRequest,
    AppointmentStatus,
    Connection,
    ConnectionStatus,
    FounderProfile,
    InvestorMandate,
    MatchCase,
    MatchOutcome,
    OnboardingQuestion,
    ReviewStage,
    User,
    UserRole,
    Venture,
    VerificationStatus,
)

TEST_DATABASE_URL = "sqlite:///:memory:"
test_engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture
def isolated_track1_client():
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
                id="usr-t1-founder-1",
                email="f1.track1@nivesha.in",
                password_hash=pw,
                full_name="Founder One",
                role=UserRole.FOUNDER,
                firm_or_company="Entity One",
            ),
            User(
                id="usr-t1-founder-2",
                email="f2.track1@nivesha.in",
                password_hash=pw,
                full_name="Founder Two",
                role=UserRole.FOUNDER,
                firm_or_company="Entity Two",
            ),
            User(
                id="usr-t1-investor",
                email="inv.track1@nivesha.in",
                password_hash=pw,
                full_name="Investor One",
                role=UserRole.INVESTOR,
                firm_or_company="Capital Co",
            ),
            User(
                id="usr-t1-reviewer",
                email="rev.track1@nivesha.in",
                password_hash=pw,
                full_name="Reviewer One",
                role=UserRole.REVIEWER,
                firm_or_company="Nivesha Ventures",
            ),
            InvestorMandate(
                id="mand-t1-1",
                investor_id="usr-t1-investor",
                firm_name="Capital Co",
                target_sectors=["Manufacturing / Industrial"],
                target_stages=["EARLY_OPERATIONS"],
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


def _auth_header(user_id: str, role: str) -> dict:
    return {"Authorization": f"Bearer {create_local_token(user_id, role)}"}


def test_dep01_create_venture_persists_full_dossier_and_multi_venture(isolated_track1_client):
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    payload = {
        "company_name": "Kaveri Precision Components",
        "tag_line": "CNC aerospace tooling expansion",
        "business_context": "Precision machining enterprise",
        "sector": "FOOD HOSPITALITY",
        "location": "Bengaluru",
        "stage": "ESTABLISHED_OPERATING",
        "capital_target": 2500000,
        "ticket_min": 500000,
        "ticket_max": 2500000,
        "proposed_arrangement": "DEBT",
        "arrangement_details": {"tenure_months": 24},
        "operating_track_record": {"schema_version": "2.0", "annual_financials": []},
        "growth_plan": {"schema_version": "2.0"},
        "continuity_plan": {"schema_version": "2.0"},
        "missing_information": ["Audited GST GSTR-9 PDF pending"],
        "venture_story": {"venture_overview": "Precision unit overview"},
        "custom_answers": {
            "founder_evidence": {
                "claims": [{"claim_key": "fy24_rev", "note": "FY24 ledger", "submission_status": "SUBMITTED"}]
            }
        },
    }

    r1 = isolated_track1_client.post("/api/ventures", json=payload, headers=f1_hdr)
    assert r1.status_code == 201
    v1 = r1.json()
    assert v1["sector"] == "Food & Beverage / Hospitality"
    assert v1["proposed_arrangement"] == "DEBT"
    assert v1["arrangement_details"]["tenure_months"] == 24
    assert v1["venture_story"]["venture_overview"] == "Precision unit overview"
    assert v1["missing_information"] == ["Audited GST GSTR-9 PDF pending"]
    assert v1["custom_answers"]["founder_evidence"]["claims"][0]["note"] == "FY24 ledger"

    payload2 = {**payload, "company_name": "Kaveri Second Unit"}
    r2 = isolated_track1_client.post("/api/ventures", json=payload2, headers=f1_hdr)
    assert r2.status_code == 201

    my_list = isolated_track1_client.get("/api/ventures/me", headers=f1_hdr)
    assert my_list.status_code == 200
    assert len(my_list.json()) == 2


def test_dep01_dep02_image_ownership_and_draft_isolation(isolated_track1_client):
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    f2_hdr = _auth_header("usr-t1-founder-2", "FOUNDER")
    inv_hdr = _auth_header("usr-t1-investor", "INVESTOR")

    draft_payload = {
        "company_name": "Stealth Draft Venture",
        "tag_line": "Draft tagline",
        "business_context": "Draft context",
        "sector": "HEALTHCARE_HOSPITAL",
        "location": "Mysuru",
        "stage": "EARLY_OPERATIONS",
        "capital_target": 1500000,
        "verification_status": "DRAFT",
    }
    created = isolated_track1_client.post("/api/ventures", json=draft_payload, headers=f1_hdr)
    assert created.status_code == 201
    draft_id = created.json()["id"]
    assert created.json()["verification_status"] == "DRAFT"

    inv_list = isolated_track1_client.get("/api/ventures", headers=inv_hdr)
    assert inv_list.status_code == 200
    assert all(v["id"] != draft_id for v in inv_list.json())

    assert isolated_track1_client.get(f"/api/ventures/{draft_id}", headers=inv_hdr).status_code == 403
    assert isolated_track1_client.get(f"/api/ventures/{draft_id}", headers=f2_hdr).status_code == 403

    img_resp = isolated_track1_client.post(
        f"/api/ventures/{draft_id}/images",
        json={"image_url": "https://example.com/photo.jpg", "set_as_hero": True},
        headers=f2_hdr,
    )
    assert img_resp.status_code == 403


def test_dep04_nested_reviewer_keys_blocked_and_evidence_preserved(isolated_track1_client):
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    rev_hdr = _auth_header("usr-t1-reviewer", "REVIEWER")

    # Reject top-level due_diligence_findings, nested reviewer keys, and VERIFIED claim spoofing
    assert (
        isolated_track1_client.post(
            "/api/ventures",
            json={
                "company_name": "Spoof Co",
                "tag_line": "Tag",
                "business_context": "Ctx",
                "sector": "Manufacturing / Industrial",
                "location": "Pune",
                "stage": "EARLY_OPERATIONS",
                "capital_target": 2000000,
                "due_diligence_findings": {"financials": {"status": "VERIFIED"}},
            },
            headers=f1_hdr,
        ).status_code
        == 403
    )

    assert (
        isolated_track1_client.post(
            "/api/ventures",
            json={
                "company_name": "Nested Spoof Co",
                "tag_line": "Tag",
                "business_context": "Ctx",
                "sector": "Manufacturing / Industrial",
                "location": "Pune",
                "stage": "EARLY_OPERATIONS",
                "capital_target": 2000000,
                "arrangement_details": {"nested": {"verified_by_reviewer_id": "rev-1"}},
            },
            headers=f1_hdr,
        ).status_code
        == 403
    )

    assert (
        isolated_track1_client.post(
            "/api/ventures",
            json={
                "company_name": "Claim Spoof Co",
                "tag_line": "Tag",
                "business_context": "Ctx",
                "sector": "Manufacturing / Industrial",
                "location": "Pune",
                "stage": "EARLY_OPERATIONS",
                "capital_target": 2000000,
                "custom_answers": {
                    "founder_evidence": {"claims": [{"claim_key": "tax", "status": "VERIFIED"}]}
                },
            },
            headers=f1_hdr,
        ).status_code
        == 403
    )

    # Valid founder evidence preserves every claim attribute cleanly
    created = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "Evidence Test Co",
            "tag_line": "Tag",
            "business_context": "Context",
            "sector": "Manufacturing / Industrial",
            "location": "Pune",
            "stage": "ESTABLISHED_OPERATING",
            "capital_target": 2000000,
            "custom_answers": {
                "founder_evidence": {
                    "claims": [
                        {
                            "claim_id": "clm-1",
                            "claim_key": "tax_audit",
                            "source": "CA Audited FY24",
                            "reporting_period": "FY24",
                            "confidentiality_level": "AUTHORIZED_INVESTOR",
                            "submission_status": "SUBMITTED",
                        }
                    ]
                }
            },
        },
        headers=f1_hdr,
    )
    assert created.status_code == 201
    vid = created.json()["id"]
    assert created.json()["due_diligence_findings"] == {}
    assert created.json()["custom_answers"]["founder_evidence"]["claims"][0]["source"] == "CA Audited FY24"

    # Seed approved MatchCase + pending reviewer-approved connection directly in test DB to test invalidation
    db = TestingSessionLocal()
    try:
        v = db.query(Venture).filter(Venture.id == vid).first()
        v.verification_status = VerificationStatus.VERIFIED
        mc = MatchCase(
            id="mc-stale-test",
            venture_id=vid,
            mandate_id="mand-t1-1",
            venture_version=v.version,
            mandate_version=1,
            outcome=MatchOutcome.POTENTIALLY_SUITABLE,
            review_stage=ReviewStage.APPROVED_FOR_FACILITATION,
        )
        conn = Connection(
            id="conn-stale-test",
            venture_id=vid,
            investor_id="usr-t1-investor",
            status=ConnectionStatus.CONNECTED,
            requested_by=UserRole.INVESTOR,
            investor_consent=True,
            founder_consent=True,
            reviewer_approved=True,
        )
        db.add_all([mc, conn])
        db.commit()
    finally:
        db.close()

    # Founder tries PATCH due_diligence_findings -> 403 (never silently discarded!)
    assert (
        isolated_track1_client.patch(
            f"/api/ventures/{vid}",
            json={"due_diligence_findings": {"operational_reality": {"status": "VERIFIED"}}},
            headers=f1_hdr,
        ).status_code
        == 403
    )

    # Material edit invalidates VERIFIED status, MatchCase APPROVED_FOR_FACILITATION, and facilitated Connection
    founder_patch = isolated_track1_client.patch(
        f"/api/ventures/{vid}",
        json={"capital_target": 3000000},
        headers=f1_hdr,
    )
    assert founder_patch.status_code == 200
    assert founder_patch.json()["verification_status"] == "UNDER_REVIEW"
    assert founder_patch.json()["version"] == 2

    db = TestingSessionLocal()
    try:
        mc_after = db.query(MatchCase).filter(MatchCase.id == "mc-stale-test").first()
        conn_after = db.query(Connection).filter(Connection.id == "conn-stale-test").first()
        assert mc_after.review_stage == ReviewStage.AWAITING_REVIEW
        assert conn_after.reviewer_approved is False
        assert conn_after.status == ConnectionStatus.REQUESTED
    finally:
        db.close()


def test_dep07_three_party_consent_review_and_messaging_lockout(isolated_track1_client):
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    inv_hdr = _auth_header("usr-t1-investor", "INVESTOR")
    rev_hdr = _auth_header("usr-t1-reviewer", "REVIEWER")

    pub_v = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "Live Co",
            "tag_line": "Live",
            "business_context": "Live",
            "sector": "Manufacturing / Industrial",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 1000000,
        },
        headers=f1_hdr,
    ).json()

    # Founders cannot create connections claiming investor consent
    assert (
        isolated_track1_client.post(
            "/api/connections/request",
            json={"venture_id": pub_v["id"]},
            headers=f1_hdr,
        ).status_code
        == 403
    )

    # Investors cannot ask to connect while the venture is still under review
    assert (
        isolated_track1_client.post(
            "/api/connections/request",
            json={"venture_id": pub_v["id"]},
            headers=inv_hdr,
        ).status_code
        == 400
    )
    # A reviewer finishes checking the venture before investors can see it
    published = save_as_admin(
        isolated_track1_client,
        f"/api/ventures/{pub_v['id']}",
        json={"verification_status": "PARTIALLY_VERIFIED"},
        headers=rev_hdr,
    )
    assert published.status_code == 200

    req = isolated_track1_client.post(
        "/api/connections/request",
        json={"venture_id": pub_v["id"], "note": "Interested in facility tour."},
        headers=inv_hdr,
    )
    assert req.status_code == 200
    conn = req.json()
    cid = conn["id"]
    assert conn["status"] == "REQUESTED"
    assert conn["investor_consent"] is True
    assert conn["founder_consent"] is False
    assert conn["reviewer_approved"] is False

    # Premature chat rejected
    assert (
        isolated_track1_client.post(
            f"/api/connections/{cid}/messages",
            json={"content": "Bypass attempt"},
            headers=inv_hdr,
        ).status_code
        == 403
    )

    # Independent RBAC checks
    assert isolated_track1_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=inv_hdr).status_code == 403
    assert isolated_track1_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=f1_hdr).status_code == 403
    assert isolated_track1_client.post(f"/api/connections/{cid}/consent", json={"consent": True}, headers=rev_hdr).status_code == 403

    # Reviewer cannot send DMs even after approval
    c_founder = isolated_track1_client.post(f"/api/connections/{cid}/consent", json={"consent": True}, headers=f1_hdr)
    assert c_founder.status_code == 200
    assert c_founder.json()["status"] == "REQUESTED"

    c_rev = isolated_track1_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=rev_hdr)
    assert c_rev.status_code == 200
    assert c_rev.json()["status"] == "CONNECTED"
    assert c_rev.json()["reviewer_approved"] is True

    assert (
        isolated_track1_client.post(
            f"/api/connections/{cid}/messages",
            json={"content": "Reviewer DM check"},
            headers=rev_hdr,
        ).status_code
        == 403
    )

    msg_ok = isolated_track1_client.post(
        f"/api/connections/{cid}/messages",
        json={"content": "Now active and consented."},
        headers=inv_hdr,
    )
    assert msg_ok.status_code == 201

    # Consent withdrawal immediately locks chat and prevents reactivation
    withdraw = isolated_track1_client.post(f"/api/connections/{cid}/consent", json={"consent": False}, headers=f1_hdr)
    assert withdraw.status_code == 200
    assert withdraw.json()["status"] == "DECLINED"
    assert (
        isolated_track1_client.post(
            f"/api/connections/{cid}/messages",
            json={"content": "After withdrawal"},
            headers=inv_hdr,
        ).status_code
        == 403
    )
    assert isolated_track1_client.get(f"/api/connections/{cid}/messages", headers=inv_hdr).status_code == 403
    assert isolated_track1_client.post(f"/api/connections/{cid}/consent", json={"consent": True}, headers=f1_hdr).status_code == 409


def test_completion_sprint_30_requirements_contracts_and_validation(isolated_track1_client):
    """Verify remaining Track 2 contracts (#2-#6, #14-#18, #26-#36, #60-#72) persist cleanly and enforce guards."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")

    # Reject N/A on personal capital (#3) and double-counted contingency (#54/#57)
    bad_pers = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "Invalid Pers Cap Co",
            "tag_line": "Tag",
            "business_context": "Ctx",
            "sector": "MANUFACTURING",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 2000000,
            "continuity_plan": {
                "founder_governance": {
                    "personal_capital_invested_inr": {"status": "NOT_APPLICABLE", "value": None}
                }
            },
        },
        headers=f1_hdr,
    )
    assert bad_pers.status_code == 422

    bad_contingency = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "Dup Contingency Co",
            "tag_line": "Tag",
            "business_context": "Ctx",
            "sector": "MANUFACTURING",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 2000000,
            "arrangement_details": {
                "capital_and_valuation": {
                    "capital_allocation_items": [{"category": "Contingency", "item": "Reserve", "amount_inr": 100000}]
                }
            },
        },
        headers=f1_hdr,
    )
    assert bad_contingency.status_code == 422

    full_payload = {
        "company_name": "Complete Sprint Venture",
        "tag_line": "Full 77 contract persistence",
        "business_context": "Expanded precision tooling plant.",
        "sector": "MANUFACTURING",
        "location": "Pune",
        "stage": "ESTABLISHED_OPERATING",
        "capital_target": 5000000,
        "proposed_arrangement": "DEBT",
        "operating_track_record": {
            "annual_financials": [
                {
                    "period": "FY24-25",
                    "period_type": "FULL_FY",
                    "period_end": "2025-03-31",
                    "revenue_inr": {"status": "PROVIDED", "value": 10000000},
                    "operating_cash_flow_inr": {"status": "PROVIDED", "value": 1400000, "confidentiality": "POST_CONSENT"},
                    "depreciation_amortization_inr": {"status": "PROVIDED", "value": 300000, "confidentiality": "POST_CONSENT"},
                    "tax_expense_inr": {"status": "PROVIDED", "value": 250000, "confidentiality": "POST_CONSENT"},
                    "capex_inr": {"status": "PROVIDED", "value": 500000, "confidentiality": "POST_CONSENT"},
                }
            ],
            "current_position": {
                "accounts_receivable_inr": {"status": "PROVIDED", "value": 1200000, "confidentiality": "POST_CONSENT"},
                "accounts_payable_inr": {"status": "PROVIDED", "value": 700000, "confidentiality": "POST_CONSENT"},
                "working_capital_requirement_inr": {"status": "PROVIDED", "value": 500000, "confidentiality": "POST_CONSENT"},
                "contingent_liabilities": {"has_contingent_liabilities": False},
            },
        },
        "growth_plan": {
            "market_model": {
                "estimated_market_demand": {"sam_inr": {"status": "PROVIDED", "value": 800000000}, "catchment": "West India"},
                "major_competitors": [{"name": "Rival Precision", "positioning": "Higher cost imported"}],
                "competitive_advantages": ["Cost / Supply Advantage"],
                "research_sources_and_date": {"sources": "ACMA report", "assessment_date": "2025-02-01"},
            }
        },
        "arrangement_details": {
            "returns": {
                "expected_payment_sources": ["Operating Cash Flows"],
                "return_assumptions": "Debt service from monthly plant receipts",
                "additional_capital_obligations": {
                    "has_obligations": True,
                    "amount_inr": {"status": "PROVIDED", "value": 500000, "confidentiality": "POST_CONSENT"},
                    "obligation_date": "2027-01-01",
                },
            }
        },
        "continuity_plan": {
            "founder_governance": {
                "execution_history": {"items": [{"project_or_business": "Unit 1", "role": "MD", "period": "2018-24"}]},
                "personal_capital_invested_inr": {"status": "PROVIDED", "value": 2500000},
                "founder_ownership_pct": 85.0,
                "management_team": {"is_solo_operator": False, "members": [{"name": "A. Rao", "role": "Plant Head", "full_time": True}]},
                "succession_plan": {"interim_operator": "A. Rao", "transition_horizon_months": 6, "continuity_protocol": "Joint signatory"},
            }
        },
        "venture_story": {
            "governance_risk_exit": {
                "risk_register": [
                    {
                        "category": "Supply",
                        "description": "Steel price spike",
                        "mitigation": "Index clauses",
                        "severity": "MEDIUM",
                        "likelihood": "MEDIUM",
                        "financial_impact_inr": 400000,
                        "assessment_basis": "FY23 variance",
                    }
                ],
                "pending_regulatory_approvals": [{"permit_name": "MPCB Consent", "authority": "MPCB", "status": "ACTIVE"}],
                "dispute_resolution_mechanism": "Institutional Arbitration (MCIA / DIAC)",
                "proposed_exit_mechanism": "Scheduled 36M debt amortization",
                "exit_conditions_and_dependencies": "No prepayment penalty after 12M",
            }
        },
    }
    ok_resp = isolated_track1_client.post("/api/ventures", json=full_payload, headers=f1_hdr)
    assert ok_resp.status_code == 201
    body = ok_resp.json()
    assert body["continuity_plan"]["founder_governance"]["founder_ownership_pct"] == 85.0
    assert body["operating_track_record"]["current_position"]["working_capital_requirement_inr"]["value"] == 500000
    assert body["venture_story"]["governance_risk_exit"]["risk_register"][0]["likelihood"] == "MEDIUM"


def test_dep05_matching_recompute_rollback_draft_and_non_material_preservation(isolated_track1_client):
    """Verify DEP-05 transaction rollback, onboarding recompute, DRAFT exclusion, and non-material approval preservation."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    inv_hdr = _auth_header("usr-t1-investor", "INVESTOR")
    rev_hdr = _auth_header("usr-t1-reviewer", "REVIEWER")

    # 1. Published venture creation triggers automatic match recomputation without duplicates
    pub_resp = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "Pune Gears Ltd",
            "tag_line": "Industrial gears",
            "business_context": "Batch gear unit",
            "sector": "Manufacturing / Industrial",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 2000000,
            "ticket_min": 500000,
            "ticket_max": 2000000,
            "proposed_arrangement": "LOAN",
        },
        headers=f1_hdr,
    )
    assert pub_resp.status_code == 201
    pub_id = pub_resp.json()["id"]

    # 2. DRAFT venture creation does NOT generate active matches
    draft_resp = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "Stealth Prototype",
            "tag_line": "Hidden draft",
            "business_context": "Unpublished draft",
            "sector": "Manufacturing / Industrial",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 1500000,
            "verification_status": "DRAFT",
        },
        headers=f1_hdr,
    )
    assert draft_resp.status_code == 201
    draft_id = draft_resp.json()["id"]

    db = TestingSessionLocal()
    try:
        pub_mcs = db.query(MatchCase).filter(MatchCase.venture_id == pub_id).all()
        draft_mcs = db.query(MatchCase).filter(MatchCase.venture_id == draft_id).all()
        assert len(pub_mcs) == 1
        assert pub_mcs[0].venture_version == 1
        assert len(draft_mcs) == 0
    finally:
        db.close()

    # 3. Onboarding submission targets explicit venture_id and recomputes matches cleanly
    onb_resp = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={
            "venture_id": pub_id,
            "answers": {
                "role_archetype": "Business owner",
                "experience_years": 7,
                "core_expertise": ["Manufacturing"],
                "continuity_backup_plan": "Trained Manager",
                "three_year_goal": "Scale capacity",
                "biggest_bottleneck": "Equipment capital",
                "capital_target": 2400000,
                "capital_use": ["Machinery/Equipment"],
                "proposed_arrangement": "Secured Loan",
                "collateral_type": "Factory/Assets",
                "offered_return_rate": 12,
                "investor_involvement_pref": "Active Mentor",
                "update_cadence": "Quarterly",
            },
        },
        headers=f1_hdr,
    )
    assert onb_resp.status_code == 200
    assert onb_resp.json()["venture_id"] == pub_id

    # Seed reviewer verification, approved match, open appointment, and connected channel on pub_id
    db = TestingSessionLocal()
    try:
        v = db.query(Venture).filter(Venture.id == pub_id).first()
        mc = db.query(MatchCase).filter(MatchCase.venture_id == pub_id, MatchCase.mandate_id == "mand-t1-1").first()
        assert mc is not None
        assert mc.venture_version == v.version
        v.verification_status = VerificationStatus.VERIFIED
        mc.outcome = MatchOutcome.POTENTIALLY_SUITABLE
        mc.review_stage = ReviewStage.APPOINTMENT_REQUESTED
        appt = AppointmentRequest(
            id="appt-t1-recomp",
            venture_id=pub_id,
            investor_id="usr-t1-investor",
            founder_id="usr-t1-founder-1",
            match_case_id=mc.id,
            meeting_purpose="Initial review call",
            sharing_scope="HIGH_LEVEL_SUMMARY",
            preferred_times=["2026-12-20"],
            status=AppointmentStatus.REQUESTED,
        )
        conn = Connection(
            id="conn-t1-recomp",
            venture_id=pub_id,
            investor_id="usr-t1-investor",
            status=ConnectionStatus.CONNECTED,
            requested_by=UserRole.INVESTOR,
            investor_consent=True,
            founder_consent=True,
            reviewer_approved=True,
        )
        db.add_all([appt, conn])
        db.commit()
        pre_version = v.version
    finally:
        db.close()

    # 4. Cosmetic edits (tag_line, image, founder_narratives prose, or unchanged arrangement_details resend)
    #    MUST preserve VERIFIED, facilitation stage, connection, and version
    non_mat = isolated_track1_client.patch(
        f"/api/ventures/{pub_id}",
        json={
            "tag_line": "Updated crisp tagline",
            "venture_story": {
                "founder_narratives": {"venture_overview": "Cosmetic narrative refinement without risk/exit change."}
            },
        },
        headers=f1_hdr,
    )
    assert non_mat.status_code == 200
    assert non_mat.json()["verification_status"] == "VERIFIED"
    assert non_mat.json()["version"] == pre_version

    img_resp = isolated_track1_client.post(
        f"/api/ventures/{pub_id}/images",
        json={"image_url": "https://cdn.example.com/plant.jpg", "set_as_hero": True},
        headers=f1_hdr,
    )
    assert img_resp.status_code == 200
    assert img_resp.json()["version"] == pre_version

    db = TestingSessionLocal()
    try:
        mc_chk = db.query(MatchCase).filter(MatchCase.venture_id == pub_id).first()
        conn_chk = db.query(Connection).filter(Connection.id == "conn-t1-recomp").first()
        appt_chk = db.query(AppointmentRequest).filter(AppointmentRequest.id == "appt-t1-recomp").first()
        assert mc_chk.review_stage == ReviewStage.APPOINTMENT_REQUESTED
        assert conn_chk.reviewer_approved is True
        assert appt_chk.status == AppointmentStatus.REQUESTED
    finally:
        db.close()

    # 4b. Material edit inside venture_story.governance_risk_exit (legal disputes / exit terms) MUST invalidate approvals!
    story_mat = isolated_track1_client.patch(
        f"/api/ventures/{pub_id}",
        json={
            "venture_story": {
                "governance_risk_exit": {
                    "legal_disputes": {"pending_litigation": True, "details": "New statutory demand notice"},
                    "proposed_exit_mechanism": "Promoter buyback at 48M",
                }
            }
        },
        headers=f1_hdr,
    )
    assert story_mat.status_code == 200
    assert story_mat.json()["verification_status"] == "UNDER_REVIEW"
    assert story_mat.json()["version"] == pre_version + 1

    # Re-verify, re-facilitate, and re-approve connection before testing step 5 missing_information invalidation
    db = TestingSessionLocal()
    try:
        v2 = db.query(Venture).filter(Venture.id == pub_id).first()
        v2.verification_status = VerificationStatus.VERIFIED
        mc2 = db.query(MatchCase).filter(MatchCase.venture_id == pub_id).first()
        assert mc2.review_stage == ReviewStage.AWAITING_REVIEW
        mc2.review_stage = ReviewStage.APPOINTMENT_REQUESTED
        conn2 = db.query(Connection).filter(Connection.id == "conn-t1-recomp").first()
        assert conn2.reviewer_approved is False
        conn2.reviewer_approved = True
        conn2.status = ConnectionStatus.CONNECTED
        appt2 = db.query(AppointmentRequest).filter(AppointmentRequest.id == "appt-t1-recomp").first()
        assert appt2.status == AppointmentStatus.DECLINED
        appt2.status = AppointmentStatus.REQUESTED
        db.commit()
        pre_version = v2.version
    finally:
        db.close()

    # 5. Material edit on missing_information triggers NEEDS_MORE_INFORMATION, reconciles appointments BEFORE stage reset, and invalidates connection
    mat_resp = isolated_track1_client.patch(
        f"/api/ventures/{pub_id}",
        json={"missing_information": ["Pending GST filing verification"]},
        headers=f1_hdr,
    )
    assert mat_resp.status_code == 200
    assert mat_resp.json()["verification_status"] == "UNDER_REVIEW"
    assert mat_resp.json()["version"] == pre_version + 1

    db = TestingSessionLocal()
    try:
        mc_mat = db.query(MatchCase).filter(MatchCase.venture_id == pub_id).all()
        assert len(mc_mat) == 1  # No duplicate MatchCase records
        assert mc_mat[0].outcome == MatchOutcome.NEEDS_MORE_INFORMATION
        assert mc_mat[0].review_stage == ReviewStage.AWAITING_REVIEW
        assert mc_mat[0].venture_version == pre_version + 1
        appt_mat = db.query(AppointmentRequest).filter(AppointmentRequest.id == "appt-t1-recomp").first()
        assert appt_mat.status == AppointmentStatus.DECLINED
        conn_mat = db.query(Connection).filter(Connection.id == "conn-t1-recomp").first()
        assert conn_mat.reviewer_approved is False
        assert conn_mat.investor_consent is True
        assert conn_mat.founder_consent is True
        assert conn_mat.status == ConnectionStatus.REQUESTED
    finally:
        db.close()

    # Recomputed NEEDS_MORE_INFORMATION match stays AWAITING_REVIEW and cannot be approved for facilitation (400),
    # and direct messaging remains locked (403) even though both participant consents are True!
    assert (
        isolated_track1_client.patch(
            f"/api/matches/{mc_mat[0].id}/review",
            params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
            headers=rev_hdr,
        ).status_code
        == 400
    )
    assert (
        isolated_track1_client.post(
            "/api/connections/conn-t1-recomp/messages",
            json={"content": "Blocked while awaiting renewed reviewer approval"},
            headers=inv_hdr,
        ).status_code
        == 403
    )

    # 6. Transitioning back to DRAFT invalidates facilitation & hides from investor discovery
    db = TestingSessionLocal()
    try:
        mc_obj = db.query(MatchCase).filter(MatchCase.venture_id == pub_id).first()
        mc_obj.review_stage = ReviewStage.APPROVED_FOR_FACILITATION
        db.commit()
    finally:
        db.close()

    to_draft = isolated_track1_client.patch(
        f"/api/ventures/{pub_id}",
        json={"verification_status": "DRAFT"},
        headers=f1_hdr,
    )
    assert to_draft.status_code == 200
    assert to_draft.json()["verification_status"] == "DRAFT"
    assert isolated_track1_client.get(f"/api/ventures/{pub_id}", headers=inv_hdr).status_code == 403

    db = TestingSessionLocal()
    try:
        mc_draft = db.query(MatchCase).filter(MatchCase.venture_id == pub_id).first()
        assert mc_draft.review_stage == ReviewStage.AWAITING_REVIEW
    finally:
        db.close()

    # 7. Recomputation failure rolls back the associated venture update atomically
    with patch("app.api.ventures.recompute_matches_for_venture", side_effect=RuntimeError("boom")):
        with pytest.raises(RuntimeError):
            isolated_track1_client.patch(
                f"/api/ventures/{pub_id}",
                json={"capital_target": 9999999},
                headers=f1_hdr,
            )

    db = TestingSessionLocal()
    try:
        unchanged = db.query(Venture).filter(Venture.id == pub_id).first()
        assert unchanged.capital_target != 9999999
    finally:
        db.close()

    # Reviewer still operates cleanly under RBAC
    assert save_as_admin(
        isolated_track1_client,
        f"/api/ventures/{draft_id}",
        json={"verification_status": "UNDER_REVIEW"},
        headers=rev_hdr,
    ).status_code == 200


def test_founder_pdp_preview_visibility_levels_and_multi_venture_ownership(isolated_track1_client):
    """Verify multi-venture list, cross-founder blocks, Level A/B/C/D rules, and 3-mode Founder PDP preview."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    f2_hdr = _auth_header("usr-t1-founder-2", "FOUNDER")
    inv_hdr = _auth_header("usr-t1-investor", "INVESTOR")

    payload = {
        "company_name": "Sahyadri Foundry",
        "tag_line": "Precision castings",
        "business_context": "Automotive alloy castings.",
        "sector": "MANUFACTURING",
        "location": "Pune",
        "stage": "ESTABLISHED_OPERATING",
        "capital_target": 4000000,
        "proposed_arrangement": "DEBT",
        "verification_status": "DRAFT",
        "operating_track_record": {
            "annual_financials": [
                {
                    "period": "FY24-25",
                    "revenue_inr": {"status": "PROVIDED", "value": 10000000, "confidentiality": "AUTHORIZED_INVESTOR"},
                    "ebitda_inr": {"status": "PROVIDED", "value": 2000000, "confidentiality": "AUTHORIZED_INVESTOR"},
                    "net_profit_inr": {"status": "PROVIDED", "value": 900000, "confidentiality": "POST_CONSENT"},
                }
            ],
            "current_position": {
                "total_debt_inr": {"status": "PROVIDED", "value": 1500000, "confidentiality": "POST_CONSENT"},
                "shareholders_equity_inr": {"status": "PROVIDED", "value": 3000000, "confidentiality": "POST_CONSENT"},
            },
        },
        "growth_plan": {
            "growth_drivers": {
                "scenarios": {
                    "base": {"projected_incremental_revenue_inr": 2500000, "expected_ebitda_margin_pct": 18}
                }
            }
        },
        "arrangement_details": {
            "capital_and_valuation": {
                "cap_table": [{"holder": "Promoter", "ownership_pct": 88}],
                "partial_funding_strategy": "Phased CNC line #2",
                "deployment_milestones": [{"milestone": "CNC install", "target_month": "Month 2"}],
            },
            "returns": {
                "additional_capital_obligations": {
                    "has_obligations": True,
                    "amount_inr": {"status": "PROVIDED", "value": 300000, "confidentiality": "POST_CONSENT"},
                    "note": "Private promoter standby facility",
                }
            },
        },
        "continuity_plan": {
            "founder_governance": {
                "personal_capital_invested_inr": {"status": "PROVIDED", "value": 1200000, "confidentiality": "POST_CONSENT"},
                "founder_ownership_pct": 88.0,
            }
        },
        "venture_story": {
            "governance_risk_exit": {
                "legal_disputes": {"pending_litigation": True, "details": "Confidential Vendor Claim #88"},
                "exit_conditions_and_dependencies": "Locked promoter put window",
            }
        },
        "custom_answers": {
            "entity_metadata": {"cin_llpin": "U27100PN2020PTC111111", "gstin": "27AAACS1111A1Z5"},
            "founder_evidence": {
                "claims": [
                    {"claim_id": "c-pub", "label": "Plant Brochure", "confidentiality_level": "AUTHORIZED_INVESTOR", "submission_status": "SUBMITTED"},
                    {"claim_id": "c-post", "label": "Audited Tax Computation", "confidentiality_level": "POST_CONSENT", "submission_status": "SUBMITTED"},
                    {"claim_id": "c-rev", "label": "Reviewer Desk Secret Memo", "confidentiality_level": "RESTRICTED_REVIEWER", "submission_status": "SUBMITTED"},
                ]
            },
        },
    }
    v1_resp = isolated_track1_client.post("/api/ventures", json=payload, headers=f1_hdr)
    assert v1_resp.status_code == 201
    vid = v1_resp.json()["id"]

    # Inject reviewer internal working notes directly in DB to verify Level C exclusion
    db = TestingSessionLocal()
    try:
        v_obj = db.query(Venture).filter(Venture.id == vid).first()
        v_obj.due_diligence_findings = {
            "operational_reality": {
                "status": "VERIFIED",
                "finding": "Factory inspected",
                "internal_notes": "PRIVATE REVIEWER WORKING PAPER",
            }
        }
        v_obj.diligence_brief = {"working_papers": "CONFIDENTIAL INTERNAL CHECKLIST"}
        db.commit()
    finally:
        db.close()

    # Cross-founder & investor preview restrictions + no Founder self-VERIFIED on PATCH
    assert isolated_track1_client.get(f"/api/ventures/{vid}/preview", headers=f2_hdr).status_code == 403
    assert isolated_track1_client.get(f"/api/ventures/{vid}/preview", headers=inv_hdr).status_code == 403
    assert isolated_track1_client.patch(f"/api/ventures/{vid}", json={"verification_status": "VERIFIED"}, headers=f1_hdr).status_code == 403

    # Founder can preview own DRAFT venture in all 3 modes without auto-publishing or creating connections
    pre_prev = isolated_track1_client.get(f"/api/ventures/{vid}/preview?mode=INVESTOR_PRE_CONSENT", headers=f1_hdr)
    assert pre_prev.status_code == 200
    pre_json = pre_prev.json()
    assert pre_json["verification_status"] == "DRAFT"
    assert pre_json["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["value"] is None
    assert pre_json["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["status"] == "REDACTED_PRE_CONSENT"
    assert pre_json["growth_plan"]["growth_drivers"]["scenarios"]["redacted"] is True
    assert pre_json["arrangement_details"]["capital_and_valuation"]["cap_table"] == []
    assert pre_json["arrangement_details"]["capital_and_valuation"]["cap_table_redacted"] is True
    assert pre_json["continuity_plan"]["founder_governance"]["founder_ownership_pct"] is None
    assert pre_json["venture_story"]["governance_risk_exit"]["legal_disputes"]["details"] is None
    assert pre_json["custom_answers"]["entity_metadata"]["cin_llpin"] is None
    assert "internal_notes" not in pre_json["due_diligence_findings"]["operational_reality"]
    assert "working_papers" not in pre_json["diligence_brief"]

    post_prev = isolated_track1_client.get(f"/api/ventures/{vid}/preview?mode=INVESTOR_POST_CONSENT", headers=f1_hdr)
    assert post_prev.status_code == 200
    post_json = post_prev.json()
    assert post_json["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["value"] == 900000
    assert post_json["custom_answers"]["entity_metadata"]["cin_llpin"] == "U27100PN2020PTC111111"
    claims_post = {c["claim_id"]: c for c in post_json["custom_answers"]["founder_evidence"]["claims"]}
    assert claims_post["c-post"]["label"] == "Audited Tax Computation"
    assert claims_post["c-rev"]["submission_status"] == "REDACTED_PRE_CONSENT"
    assert "internal_notes" not in post_json["due_diligence_findings"]["operational_reality"]

    full_prev = isolated_track1_client.get(f"/api/ventures/{vid}/preview?mode=FOUNDER_FULL", headers=f1_hdr)
    assert full_prev.status_code == 200
    full_json = full_prev.json()
    assert full_json["continuity_plan"]["founder_governance"]["founder_ownership_pct"] == 88.0
    assert "internal_notes" not in full_json["due_diligence_findings"]["operational_reality"]
    assert "working_papers" not in full_json["diligence_brief"]

    # Preview simulation MUST NOT create real connections or publish DRAFT
    db = TestingSessionLocal()
    try:
        assert db.query(Connection).filter(Connection.venture_id == vid).count() == 0
        assert db.query(Venture).filter(Venture.id == vid).first().verification_status == VerificationStatus.DRAFT
    finally:
        db.close()


def test_onboarding_experience_handling_and_catalogue_reconciliation(isolated_track1_client):
    """Verify 0 yrs, experienced yrs never self-verify resilience, legacy ranges, repeated preservation, invalid 422, and canonical Q reconciliation."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    f2_hdr = _auth_header("usr-t1-founder-2", "FOUNDER")

    # 1. Seed stale legacy Q2 & Q9 rows in onboarding_questions and ensure canonical definitions win
    db = TestingSessionLocal()
    try:
        db.add_all([
            OnboardingQuestion(
                id="q-v1-02-experience",
                section="BACKGROUND",
                stage="founder_discovery",
                category="background",
                ui_control_type="tap_cards",
                is_v1_essential=True,
                question_key="experience_years",
                label="Outdated Seed Q2 Label",
                question_type="SELECT",
                options=[{"value": "0-2 yrs", "label": "0-2 yrs"}],
                is_mandatory=True,
                order=2,
            ),
            OnboardingQuestion(
                id="q-v1-09-arrangement",
                section="DEAL_STRUCTURE",
                stage="founder_discovery",
                category="funding_intent",
                ui_control_type="tap_cards",
                is_v1_essential=True,
                question_key="proposed_arrangement",
                label="Outdated Seed Q9 Label",
                question_type="SELECT",
                options=[{"value": "Secured Loan", "label": "Secured Loan"}],
                is_mandatory=True,
                order=9,
            ),
        ])
        db.commit()
    finally:
        db.close()

    q_resp = isolated_track1_client.get("/api/onboarding/questions?v1_only=true&stage=founder_discovery")
    assert q_resp.status_code == 200
    q_by_key = {item["question_key"]: item for item in q_resp.json()}
    assert len(q_by_key) == 12
    assert q_by_key["experience_years"]["id"] == "q-v1-02-experience"
    assert q_by_key["experience_years"]["question_type"] == "NUMBER"
    assert q_by_key["experience_years"]["ui_control_type"] == "numeric_presets"
    arr_values = [opt["value"] for opt in q_by_key["proposed_arrangement"]["options"]]
    assert arr_values == ["DEBT", "EQUITY", "REVENUE_SHARE", "PARTIAL_BUYOUT", "HYBRID", "NEED_GUIDANCE"]

    # 2. Invalid experience_years values rejected cleanly with 422
    base_answers = {
        "role_archetype": "First-time founder",
        "core_expertise": ["Operations"],
        "continuity_backup_plan": "Co-founder/Partner",
        "three_year_goal": "Launch new product",
        "biggest_bottleneck": "Insufficient capital",
        "capital_target": 1500000,
        "proposed_arrangement": "DEBT",
        "sector": "MANUFACTURING",
        "location": "Pune",
        "stage": "EARLY_OPERATIONS",
    }
    for bad_exp in (-1, 1.5, 99, "not-a-number", True):
        bad_resp = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={"answers": {**base_answers, "experience_years": bad_exp}},
            headers=f1_hdr,
        )
        assert bad_resp.status_code == 422

    # 3. Zero years experience (0) is valid, persisted as "0", never sets past_resilience_verified
    zero_resp = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={"answers": {**base_answers, "experience_years": 0, "company_name": "Zero Year Venture"}},
        headers=f1_hdr,
    )
    assert zero_resp.status_code == 200
    v1_id = zero_resp.json()["venture_id"]
    prof_zero = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
    assert prof_zero["experience_years"] == "0"
    assert prof_zero["raw_discovery_answers"]["experience_bucket"] == "0-2 yrs"
    assert prof_zero["past_resilience_verified"] is False

    # 4. Experienced founder (14 yrs) does NOT auto-verify past_resilience_verified; repeated partial submit preserves unrelated fields & targets second venture
    second_v = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "Second Targeted Unit",
            "tag_line": "Unit two",
            "business_context": "Expansion",
            "sector": "MANUFACTURING",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 3000000,
        },
        headers=f1_hdr,
    ).json()

    partial_repeat = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={
            "venture_id": second_v["id"],
            "answers": {
                "experience_years": 14,
                "capital_target": 3500000,
                "proposed_arrangement": "EQUITY",
            },
        },
        headers=f1_hdr,
    )
    assert partial_repeat.status_code == 200
    assert partial_repeat.json()["venture_id"] == second_v["id"]

    prof_exp = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
    assert prof_exp["experience_years"] == "14"
    assert prof_exp["raw_discovery_answers"]["experience_bucket"] == "10+ yrs"
    assert prof_exp["role_archetype"] == "First-time founder"
    assert prof_exp["core_expertise"] == ["Operations"]
    assert prof_exp["past_resilience_verified"] is False

    # Unrelated first venture untouched by second venture targeting
    v1_after = isolated_track1_client.get(f"/api/ventures/{v1_id}", headers=f1_hdr).json()
    assert v1_after["capital_target"] == 1500000

    # 5. Legacy experience range supported cleanly without fabricating integer years, and missing value allowed
    legacy_resp = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={"answers": {**base_answers, "experience_years": "6-10 yrs"}},
        headers=f2_hdr,
    )
    assert legacy_resp.status_code == 200
    prof_leg = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f2_hdr).json()
    assert prof_leg["experience_years"] == "6-10 yrs"
    assert prof_leg["past_resilience_verified"] is False

    missing_resp = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={"answers": {"capital_target": 2000000, "proposed_arrangement": "HYBRID"}},
        headers=f2_hdr,
    )
    assert missing_resp.status_code == 200
    prof_after_missing = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f2_hdr).json()
    assert prof_after_missing["experience_years"] == "6-10 yrs"
    assert prof_after_missing["past_resilience_verified"] is False


def test_f01_f04_experience_validation_and_authoritative_bucket(isolated_track1_client):
    """Verify F-01 experience validation parity and F-04 authoritative experience_bucket across onboarding & profile PATCH."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    f2_hdr = _auth_header("usr-t1-founder-2", "FOUNDER")
    inv_hdr = _auth_header("usr-t1-investor", "INVESTOR")
    rev_hdr = _auth_header("usr-t1-reviewer", "REVIEWER")

    base_answers = {
        "role_archetype": "Business owner",
        "core_expertise": ["Operations"],
        "continuity_backup_plan": "Trained Manager",
        "three_year_goal": "Scale capacity",
        "biggest_bottleneck": "Equipment capital",
        "capital_target": 2000000,
        "proposed_arrangement": "DEBT",
        "sector": "MANUFACTURING",
        "location": "Pune",
        "stage": "EARLY_OPERATIONS",
        "company_name": "Experience Guard Co",
    }

    # 1. Invalid inputs rejected cleanly (422) on /submit with ZERO partial DB persistence
    for bad_exp in (-1, "-1", 76, "76", "1e2", 1.5, "3.5", True, False, "abc", "10-20 yrs", "NaN", "inf", "-inf", "Infinity"):
        bad_sub = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={"answers": {**base_answers, "experience_years": bad_exp}},
            headers=f1_hdr,
        )
        assert bad_sub.status_code == 422, f"Expected 422 on submit for {bad_exp!r}, got {bad_sub.status_code}"

    # Direct NaN / inf floats also rejected by shared validator
    for non_finite in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError):
            parse_experience_years_input(non_finite)

    # Zero partial persistence after failed submits
    assert isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).status_code == 404
    assert isolated_track1_client.get("/api/ventures/me", headers=f1_hdr).json() == []

    # Missing experience does not fabricate experience_bucket even if client sends one
    no_exp_sub = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={"answers": {**base_answers, "create_new_venture": True, "experience_bucket": "10+ yrs"}},
        headers=f1_hdr,
    )
    assert no_exp_sub.status_code == 200
    v_no_exp_id = no_exp_sub.json()["venture_id"]
    prof_no_exp = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
    assert prof_no_exp["experience_years"] is None
    assert "experience_bucket" not in prof_no_exp["raw_discovery_answers"]
    v_no_exp = isolated_track1_client.get(f"/api/ventures/{v_no_exp_id}", headers=f1_hdr).json()
    assert "experience_bucket" not in v_no_exp["custom_answers"]

    # 2. Zero years + contradictory client experience_bucket ("10+ yrs") -> backend overwrites to "0-2 yrs" in BOTH profile & venture
    zero_spoof_sub = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={
            "answers": {
                **base_answers,
                "venture_id": v_no_exp_id,
                "experience_years": 0,
                "experience_bucket": "10+ yrs",
            }
        },
        headers=f1_hdr,
    )
    assert zero_spoof_sub.status_code == 200
    prof_zero = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
    assert prof_zero["experience_years"] == "0"
    assert prof_zero["raw_discovery_answers"]["experience_bucket"] == "0-2 yrs"
    assert prof_zero["past_resilience_verified"] is False
    v_after_zero = isolated_track1_client.get(f"/api/ventures/{v_no_exp_id}", headers=f1_hdr).json()
    assert v_after_zero["custom_answers"]["experience_years"] == "0"
    assert v_after_zero["custom_answers"]["experience_bucket"] == "0-2 yrs"

    # 3. Invalid PATCH /founder-profile rejected (422) without persisting partial identity changes (title unchanged)
    for bad_patch in (-1, "-1", 76, "76", 1.5, True, False, "abc", "NaN", "inf", "-inf", "Infinity"):
        bad_p = isolated_track1_client.patch(
            "/api/onboarding/founder-profile",
            json={"title": "Should Not Persist", "experience_years": bad_patch},
            headers=f1_hdr,
        )
        assert bad_p.status_code == 422, f"Expected 422 on PATCH for {bad_patch!r}, got {bad_p.status_code}"
    after_bad_patch = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
    assert after_bad_patch["title"] != "Should Not Persist"
    assert after_bad_patch["experience_years"] == "0"
    assert after_bad_patch["raw_discovery_answers"]["experience_bucket"] == "0-2 yrs"

    # 4. PATCH /founder-profile accepts 0, 75, numeric strings, legacy ranges & recomputes authoritative bucket cleanly
    for exp_in, expected_years, expected_bucket in (
        (75, "75", "10+ yrs"),
        ("0", "0", "0-2 yrs"),
        (" 4 ", "4", "3-5 yrs"),
        ("8", "8", "6-10 yrs"),
        ("3-5 yrs", "3-5 yrs", "3-5 yrs"),
        ("6–10 yrs", "6–10 yrs", "6-10 yrs"),
        ("12+ yrs", "12+ yrs", "10+ yrs"),
    ):
        ok_p = isolated_track1_client.patch(
            "/api/onboarding/founder-profile",
            json={"experience_years": exp_in},
            headers=f1_hdr,
        )
        assert ok_p.status_code == 200
        data = ok_p.json()
        assert data["experience_years"] == expected_years
        assert data["raw_discovery_answers"]["experience_years"] == expected_years
        assert data["raw_discovery_answers"]["experience_bucket"] == expected_bucket
        assert data["past_resilience_verified"] is False

    # 5. Unrelated PATCH preserves existing experience_years and experience_bucket
    unrelated_p = isolated_track1_client.patch(
        "/api/onboarding/founder-profile",
        json={"title": "Managing Director", "three_year_goal": "Launch new product"},
        headers=f1_hdr,
    )
    assert unrelated_p.status_code == 200
    unrel_data = unrelated_p.json()
    assert unrel_data["title"] == "Managing Director"
    assert unrel_data["experience_years"] == "12+ yrs"
    assert unrel_data["raw_discovery_answers"]["experience_bucket"] == "10+ yrs"

    # Clearing experience explicitly (empty string or null) clears both experience_years and experience_bucket without fabricating
    clear_p = isolated_track1_client.patch(
        "/api/onboarding/founder-profile",
        json={"experience_years": ""},
        headers=f1_hdr,
    )
    assert clear_p.status_code == 200
    assert clear_p.json()["experience_years"] is None
    assert "experience_years" not in clear_p.json()["raw_discovery_answers"]
    assert "experience_bucket" not in clear_p.json()["raw_discovery_answers"]

    # Boundary 75 accepted through /submit as well
    sub_75 = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={"answers": {**base_answers, "venture_id": v_no_exp_id, "experience_years": 75}},
        headers=f1_hdr,
    )
    assert sub_75.status_code == 200
    prof_75 = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
    assert prof_75["experience_years"] == "75"
    assert prof_75["raw_discovery_answers"]["experience_bucket"] == "10+ yrs"
    assert prof_75["past_resilience_verified"] is False

    # Existing Founder with valid experience submits another venture WITHOUT experience_years + conflicting experience_bucket:
    # profile's authoritative 75 / "10+ yrs" stays intact and new venture omits spoofed bucket
    second_spoof_sub = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={
            "answers": {
                **base_answers,
                "create_new_venture": True,
                "company_name": "Second Bucket Spoof Check Co",
                "experience_bucket": "0-2 yrs",
            }
        },
        headers=f1_hdr,
    )
    assert second_spoof_sub.status_code == 200
    v2_id = second_spoof_sub.json()["venture_id"]
    prof_after_second = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
    assert prof_after_second["experience_years"] == "75"
    assert prof_after_second["raw_discovery_answers"]["experience_bucket"] == "10+ yrs"
    v2_detail = isolated_track1_client.get(f"/api/ventures/{v2_id}", headers=f1_hdr).json()
    assert "experience_bucket" not in v2_detail["custom_answers"]

    # Explicit null also clears experience_years and raw_discovery_answers bucket consistently
    null_clear_p = isolated_track1_client.patch(
        "/api/onboarding/founder-profile",
        json={"experience_years": None},
        headers=f1_hdr,
    )
    assert null_clear_p.status_code == 200
    assert null_clear_p.json()["experience_years"] is None
    assert "experience_years" not in null_clear_p.json()["raw_discovery_answers"]
    assert "experience_bucket" not in null_clear_p.json()["raw_discovery_answers"]

    # 6. Role & ownership enforcement remain intact (unauth 401, non-founder 403, cross-founder 403)
    assert isolated_track1_client.patch("/api/onboarding/founder-profile", json={"experience_years": 5}).status_code == 401
    assert isolated_track1_client.patch("/api/onboarding/founder-profile", json={"experience_years": 5}, headers=inv_hdr).status_code == 403
    assert isolated_track1_client.patch("/api/onboarding/founder-profile", json={"experience_years": 5}, headers=rev_hdr).status_code == 403
    assert isolated_track1_client.post("/api/onboarding/submit", json={"answers": {**base_answers, "experience_years": 5}}, headers=inv_hdr).status_code == 403
    assert isolated_track1_client.post("/api/onboarding/submit", json={"venture_id": v_no_exp_id, "answers": {**base_answers, "experience_years": 5}}, headers=f2_hdr).status_code == 403


def test_f02_f03_f05_capital_ticket_and_analyze_security(isolated_track1_client, monkeypatch):
    """Verify F-02 capital integrity, non-conflicting F-03 floor/ticket bounds, and F-05 analyze auth/size/rate-limit."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    f2_hdr = _auth_header("usr-t1-founder-2", "FOUNDER")
    inv_hdr = _auth_header("usr-t1-investor", "INVESTOR")
    rev_hdr = _auth_header("usr-t1-reviewer", "REVIEWER")

    reset_analyze_rate_limits()
    try:
        # F-05: Unauthenticated (401) & non-Founder roles (403) rejected; authenticated Founder allowed (200)
        assert isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}).status_code == 401
        assert isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}, headers=inv_hdr).status_code == 403
        assert isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}, headers=rev_hdr).status_code == 403

        # Request-size protections: > 60 keys -> 422, > 32KB JSON -> 422, Content-Length > 65536 -> 413
        assert (
            isolated_track1_client.post(
                "/api/onboarding/analyze",
                json={"answers": {f"k_{i}": i for i in range(65)}},
                headers=f1_hdr,
            ).status_code
            == 422
        )
        assert (
            isolated_track1_client.post(
                "/api/onboarding/analyze",
                json={"answers": {"oversized_note": "x" * 33000}},
                headers=f1_hdr,
            ).status_code
            == 422
        )
        assert (
            isolated_track1_client.post(
                "/api/onboarding/analyze",
                json={"answers": {"ok": 1}},
                headers={**f1_hdr, "Content-Length": "70000"},
            ).status_code
            == 413
        )
        # Actual body > 65536 bytes with falsified small Content-Length must ALSO be rejected (413)
        spoofed_oversized_body = json.dumps({"answers": {}, "extra_pad": "y" * 70000}).encode("utf-8")
        assert (
            isolated_track1_client.post(
                "/api/onboarding/analyze",
                content=spoofed_oversized_body,
                headers={
                    **f1_hdr,
                    "Content-Type": "application/json",
                    "Content-Length": "12",
                },
            ).status_code
            == 413
        )

        # F-02: Missing, null, and empty capital must NOT fabricate ₹10L in /analyze
        for empty_ans in ({}, {"capital_target": None}, {"capital_target": ""}, {"capital_target": "   "}):
            ana_missing = isolated_track1_client.post(
                "/api/onboarding/analyze",
                json={"answers": empty_ans},
                headers=f1_hdr,
            )
            assert ana_missing.status_code == 200
            blocks = ana_missing.json()["prefilled_story_blocks"]
            assert blocks["capital_target"] is None
            assert blocks["capital_target_status"] == "MISSING_INPUT"
            assert ana_missing.json()["ticket_guardrail"] is None

        # Advisory guardrail for < ₹10L still functions on /analyze
        ana_low = isolated_track1_client.post(
            "/api/onboarding/analyze",
            json={"answers": {"capital_target": 500000}},
            headers=f1_hdr,
        )
        assert ana_low.status_code == 200
        assert ana_low.json()["prefilled_story_blocks"]["capital_target"] == 500000.0
        assert ana_low.json()["ticket_guardrail"]["triggered"] is True

        # Malformed, zero, negative, boolean, NaN, and infinity rejected cleanly (422, never 500) on /analyze
        reset_analyze_rate_limits()
        for bad_cap in ("abc", 0, "0", -500000, True, False, "NaN", "inf", "-inf", "Infinity"):
            assert (
                isolated_track1_client.post(
                    "/api/onboarding/analyze",
                    json={"answers": {"capital_target": bad_cap}},
                    headers=f1_hdr,
                ).status_code
                == 422
            )
        for non_finite in (float("nan"), float("inf"), float("-inf")):
            with pytest.raises(ValueError):
                parse_positive_finite_inr(non_finite, field_name="capital_target")

        # F-05 Rate limiting: threshold (10/window) -> HTTP 429 with Retry-After, per-user isolation, and recovery
        reset_analyze_rate_limits()
        fake_clock = [1000.0]
        monkeypatch.setattr("app.api.onboarding.time.monotonic", lambda: fake_clock[0])

        for _ in range(ANALYZE_RATE_LIMIT_MAX_REQUESTS):
            r_ok = isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}, headers=f1_hdr)
            assert r_ok.status_code == 200

        r_blocked = isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}, headers=f1_hdr)
        assert r_blocked.status_code == 429
        assert int(r_blocked.headers["Retry-After"]) >= 1

        # Different founder's bucket remains unaffected
        assert isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}, headers=f2_hdr).status_code == 200

        # Window expiry restores access cleanly
        fake_clock[0] += ANALYZE_RATE_LIMIT_WINDOW_SECONDS + 1.0
        assert isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}, headers=f1_hdr).status_code == 200

        # F-05 Concurrency & Bounded Storage checks (test _enforce_analyze_rate_limit directly across threads
        # to avoid sharing a single non-thread-safe in-memory SQLite TestClient Session in get_current_user)
        reset_analyze_rate_limits()
        monkeypatch.setattr("app.api.onboarding.time.monotonic", lambda: 2000.0)

        def _hit_limiter(_: int) -> int:
            try:
                _enforce_analyze_rate_limit("user:concurrent-founder")
                return 200
            except HTTPException as exc:
                return exc.status_code

        with ThreadPoolExecutor(max_workers=8) as pool:
            concurrent_statuses = list(pool.map(_hit_limiter, range(15)))
        assert concurrent_statuses.count(200) == ANALYZE_RATE_LIMIT_MAX_REQUESTS
        assert concurrent_statuses.count(429) == 5

        reset_analyze_rate_limits()
        now_clock = [3000.0]
        monkeypatch.setattr("app.api.onboarding.time.monotonic", lambda: now_clock[0])
        for i in range(_ANALYZE_MAX_TRACKED_KEYS + 100):
            _enforce_analyze_rate_limit(f"user:churn-{i}")
        assert len(_analyze_rate_buckets) <= _ANALYZE_MAX_TRACKED_KEYS
        now_clock[0] += ANALYZE_RATE_LIMIT_WINDOW_SECONDS + 5.0
        _enforce_analyze_rate_limit("user:after-expiry")
        assert len(_analyze_rate_buckets) == 1

        # F-02 & F-03 on /submit: Reject missing, malformed, zero, negative, boolean, non-finite, and < ₹10L with ZERO DB mutations
        base_valid = {
            "role_archetype": "Business owner",
            "experience_years": 4,
            "core_expertise": ["Operations"],
            "continuity_backup_plan": "Trained Manager",
            "three_year_goal": "Scale capacity",
            "biggest_bottleneck": "Equipment capital",
            "capital_target": 1000000,
            "proposed_arrangement": "DEBT",
            "sector": "MANUFACTURING",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "company_name": "Closure Test Ventures",
        }
        for bad_sub_ans in (
            {"role_archetype": "Business owner", "experience_years": 4, "proposed_arrangement": "DEBT"},
            {**base_valid, "capital_target": None},
            {**base_valid, "capital_target": ""},
            {**base_valid, "capital_target": "abc"},
            {**base_valid, "capital_target": 0},
            {**base_valid, "capital_target": -250000},
            {**base_valid, "capital_target": True},
            {**base_valid, "capital_target": False},
            {**base_valid, "capital_target": "NaN"},
            {**base_valid, "capital_target": "inf"},
            {**base_valid, "capital_target": 500000},  # below ₹10L platform floor at submission
        ):
            r_bad_sub = isolated_track1_client.post(
                "/api/onboarding/submit",
                json={"answers": bad_sub_ans},
                headers=f1_hdr,
            )
            assert r_bad_sub.status_code == 422

        # Zero DB mutations after failed /submit attempts
        assert isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).status_code == 404
        assert isolated_track1_client.get("/api/ventures/me", headers=f1_hdr).json() == []

        # Exact ₹10,00,000 accepted on /submit WITHOUT fabricating ticket_min or ticket_max
        r_exact_10l = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={"answers": {**base_valid, "create_new_venture": True, "capital_target": 1000000}},
            headers=f1_hdr,
        )
        assert r_exact_10l.status_code == 200
        v_10l_id = r_exact_10l.json()["venture_id"]
        v_10l = isolated_track1_client.get(f"/api/ventures/{v_10l_id}", headers=f1_hdr).json()
        assert v_10l["capital_target"] == 1000000.0
        assert v_10l["ticket_min"] is None
        assert v_10l["ticket_max"] is None
        assert any("ticket" in msg.lower() and "missing" in msg.lower() for msg in v_10l["missing_information"])

        # Incomplete ticket (only ticket_min=5L supplied) does NOT fabricate ticket_max=capital_target
        r_partial_min = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={
                "answers": {
                    **base_valid,
                    "create_new_venture": True,
                    "company_name": "Partial Ticket Min Only",
                    "capital_target": 2000000,
                    "ticket_min": 500000,
                }
            },
            headers=f1_hdr,
        )
        assert r_partial_min.status_code == 200
        v_partial = isolated_track1_client.get(f"/api/ventures/{r_partial_min.json()['venture_id']}", headers=f1_hdr).json()
        assert v_partial["ticket_min"] == 500000.0
        assert v_partial["ticket_max"] is None
        assert any("ticket_max" in msg.lower() for msg in v_partial["missing_information"])

        # Explicit valid Founder tickets via /onboarding/submit preserved (including < ₹10L tickets)
        r_explicit_submit = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={
                "answers": {
                    **base_valid,
                    "create_new_venture": True,
                    "company_name": "Explicit Ticket Submit Co",
                    "capital_target": 2500000,
                    "ticket_min": 500000,
                    "ticket_max": 1500000,
                }
            },
            headers=f1_hdr,
        )
        assert r_explicit_submit.status_code == 200
        v_exp = isolated_track1_client.get(f"/api/ventures/{r_explicit_submit.json()['venture_id']}", headers=f1_hdr).json()
        assert v_exp["ticket_min"] == 500000.0
        assert v_exp["ticket_max"] == 1500000.0
        assert not any("ticket" in msg.lower() for msg in v_exp["missing_information"])

        # Invalid tickets via /onboarding/submit rejected 422 before any DB mutation
        profile_before_bad_tickets = isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json()
        ventures_count_before = len(isolated_track1_client.get("/api/ventures/me", headers=f1_hdr).json())
        for bad_ticket_ans in (
            {**base_valid, "create_new_venture": True, "capital_target": 2000000, "ticket_min": 0},
            {**base_valid, "create_new_venture": True, "capital_target": 2000000, "ticket_min": -100000},
            {**base_valid, "create_new_venture": True, "capital_target": 2000000, "ticket_max": False},
            {**base_valid, "create_new_venture": True, "capital_target": 2000000, "ticket_min": "abc"},
            {**base_valid, "create_new_venture": True, "capital_target": 2000000, "ticket_max": "NaN"},
            {**base_valid, "create_new_venture": True, "capital_target": 2000000, "ticket_min": 1500000, "ticket_max": 1000000},
            {**base_valid, "create_new_venture": True, "capital_target": 2000000, "ticket_max": 2500000},
        ):
            assert (
                isolated_track1_client.post(
                    "/api/onboarding/submit",
                    json={"answers": bad_ticket_ans},
                    headers=f1_hdr,
                ).status_code
                == 422
            )
        assert isolated_track1_client.get("/api/onboarding/founder-profile", headers=f1_hdr).json() == profile_before_bad_tickets
        assert len(isolated_track1_client.get("/api/ventures/me", headers=f1_hdr).json()) == ventures_count_before

        # F-03: Valid individual investor tickets < ₹10L (e.g. ₹5L) allowed on /ventures; invalid ticket bounds -> 422
        r_valid_5l_ticket = isolated_track1_client.post(
            "/api/ventures",
            json={
                "company_name": "Micro-Ticket Industrial Unit",
                "tag_line": "CNC expansion",
                "business_context": "Precision job shop",
                "sector": "MANUFACTURING",
                "location": "Pune",
                "stage": "EARLY_OPERATIONS",
                "capital_target": 3000000,
                "ticket_min": 500000,
                "ticket_max": 1800000,
            },
            headers=f1_hdr,
        )
        assert r_valid_5l_ticket.status_code == 201
        v_custom_id = r_valid_5l_ticket.json()["id"]
        assert r_valid_5l_ticket.json()["ticket_min"] == 500000.0
        assert r_valid_5l_ticket.json()["ticket_max"] == 1800000.0

        # Draft venture < ₹10L preserved cleanly via POST /ventures and onboarding/submit update
        r_draft = isolated_track1_client.post(
            "/api/ventures",
            json={
                "company_name": "Early Draft Venture",
                "tag_line": "Draft",
                "business_context": "Pre-seed prototype",
                "sector": "MANUFACTURING",
                "location": "Pune",
                "stage": "PRE_REVENUE_PROJECT",
                "capital_target": 500000,
                "ticket_min": 100000,
                "ticket_max": 500000,
                "verification_status": "DRAFT",
            },
            headers=f1_hdr,
        )
        assert r_draft.status_code == 201
        draft_id = r_draft.json()["id"]
        assert (
            isolated_track1_client.post(
                "/api/onboarding/submit",
                json={"venture_id": draft_id, "answers": {**base_valid, "capital_target": 600000}},
                headers=f1_hdr,
            ).status_code
            == 200
        )

        # Invalid ticket bounds & < ₹10L non-DRAFT venture rejected 422
        for bad_v_payload in (
            {"capital_target": 500000},
            {"capital_target": 2000000, "ticket_min": 1500000, "ticket_max": 1000000},
            {"capital_target": 2000000, "ticket_min": 2500000},
            {"capital_target": 2000000, "ticket_max": 2500000},
            {"capital_target": 2000000, "ticket_min": 0},
        ):
            assert (
                isolated_track1_client.post(
                    "/api/ventures",
                    json={
                        "company_name": "Bad Ticket Co",
                        "tag_line": "Tag",
                        "business_context": "Ctx",
                        "sector": "MANUFACTURING",
                        "location": "Pune",
                        "stage": "EARLY_OPERATIONS",
                        **bad_v_payload,
                    },
                    headers=f1_hdr,
                ).status_code
                == 422
            )

        # Preserving legitimate custom terms when raising capital_target via onboarding/submit;
        # rejecting reduction below configured ticket_max (both /submit and PATCH /ventures)
        r_raise_keep = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={"venture_id": v_custom_id, "answers": {**base_valid, "capital_target": "40,00,000"}},
            headers=f1_hdr,
        )
        assert r_raise_keep.status_code == 200
        v_after_raise = isolated_track1_client.get(f"/api/ventures/{v_custom_id}", headers=f1_hdr).json()
        assert v_after_raise["capital_target"] == 4000000.0
        assert v_after_raise["ticket_min"] == 500000.0
        assert v_after_raise["ticket_max"] == 1800000.0

        # Capital reduction to 1,200,000 (< ticket_max 1,800,000) rejected cleanly (422) without mutating venture,
        # unless valid replacement ticket terms (<= 1,200,000) are explicitly supplied
        assert (
            isolated_track1_client.post(
                "/api/onboarding/submit",
                json={"venture_id": v_custom_id, "answers": {**base_valid, "capital_target": 1200000}},
                headers=f1_hdr,
            ).status_code
            == 422
        )
        assert (
            isolated_track1_client.patch(
                f"/api/ventures/{v_custom_id}",
                json={"capital_target": 1200000},
                headers=f1_hdr,
            ).status_code
            == 422
        )
        v_unchanged = isolated_track1_client.get(f"/api/ventures/{v_custom_id}", headers=f1_hdr).json()
        assert v_unchanged["capital_target"] == 4000000.0

        # Valid capital reduction >= ticket_max (40L -> 20L, still >= 18L ticket_max) succeeds & preserves terms
        assert (
            isolated_track1_client.patch(
                f"/api/ventures/{v_custom_id}",
                json={"capital_target": 2000000},
                headers=f1_hdr,
            ).status_code
            == 200
        )
        v_reduced = isolated_track1_client.get(f"/api/ventures/{v_custom_id}", headers=f1_hdr).json()
        assert v_reduced["capital_target"] == 2000000.0
        assert v_reduced["ticket_min"] == 500000.0
        assert v_reduced["ticket_max"] == 1800000.0

        # Lowering capital_target below old ticket_max WITH explicit valid replacement ticket terms succeeds
        r_replace_tickets = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={
                "venture_id": v_custom_id,
                "answers": {
                    **base_valid,
                    "capital_target": 1200000,
                    "ticket_min": 250000,
                    "ticket_max": 900000,
                },
            },
            headers=f1_hdr,
        )
        assert r_replace_tickets.status_code == 200
        v_replaced = isolated_track1_client.get(f"/api/ventures/{v_custom_id}", headers=f1_hdr).json()
        assert v_replaced["capital_target"] == 1200000.0
        assert v_replaced["ticket_min"] == 250000.0
        assert v_replaced["ticket_max"] == 900000.0
        assert not any("ticket" in msg.lower() for msg in v_replaced["missing_information"])
    finally:
        reset_analyze_rate_limits()


def test_c01_strict_numeric_validation_and_boolean_coercion(isolated_track1_client):
    """Verify C-01 strict INR parsing, overflow protection, and API-level boolean rejection."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")

    # Valid Indian and international formatting preserved
    for valid_raw, expected in (
        ("10,00,000", 1000000.0),
        ("1,00,00,000.50", 10000000.5),
        ("40,00,000", 4000000.0),
        ("1,000,000", 1000000.0),
        ("1,000", 1000.0),
        ("1000000.25", 1000000.25),
        (Decimal("2500000"), 2500000.0),
    ):
        assert parse_positive_finite_inr(valid_raw, field_name="capital_target") == expected

    # Malformed commas, underscores, ambiguous strings, overflow, booleans, non-finite, zero/negatives rejected
    for bad_val in (
        "1,,000",
        ",1000",
        "1000,",
        "1,2,3",
        "1,00,00",
        "1,0000",
        "0,100",
        "1_000_000",
        "1e6",
        "+1000000",
        ".5",
        "1000.",
        "10 00 000",
        "0",
        "0.00",
        0,
        -500,
        "-500",
        True,
        False,
        float("nan"),
        float("inf"),
        float("-inf"),
        10**400,
        Decimal("1e500"),
        Decimal("sNaN"),
        "1" * 500,
        "1e500",
    ):
        with pytest.raises(ValueError):
            parse_positive_finite_inr(bad_val, field_name="capital_target")

    # API-level boolean & malformed coercion tests on POST /api/ventures and PATCH /api/ventures/{id}
    base_venture = {
        "company_name": "C01 Venture Co",
        "tag_line": "Precision unit",
        "business_context": "Expansion",
        "sector": "MANUFACTURING",
        "location": "Pune",
        "stage": "EARLY_OPERATIONS",
        "capital_target": 2500000,
    }
    for bad_create in (
        {**base_venture, "capital_target": True, "verification_status": "DRAFT"},
        {**base_venture, "capital_target": False, "verification_status": "DRAFT"},
        {**base_venture, "ticket_min": True},
        {**base_venture, "ticket_max": False},
        {**base_venture, "ticket_min": "1,,000"},
    ):
        assert isolated_track1_client.post("/api/ventures", json=bad_create, headers=f1_hdr).status_code == 422

    created = isolated_track1_client.post("/api/ventures", json=base_venture, headers=f1_hdr)
    assert created.status_code == 201
    vid = created.json()["id"]

    for bad_patch in (
        {"capital_target": True},
        {"capital_target": False},
        {"ticket_min": True},
        {"ticket_max": True},
        {"ticket_min": False},
        {"ticket_max": False},
        {"ticket_min": ""},
        {"capital_target": "1,0000"},
    ):
        assert isolated_track1_client.patch(f"/api/ventures/{vid}", json=bad_patch, headers=f1_hdr).status_code == 422

    # Extreme integer overflow (10**400) in raw JSON produces controlled 422 (never 500)
    reset_analyze_rate_limits()
    huge_int_json = b'{"answers": {"capital_target": ' + (b"9" * 400) + b"}}"
    r_huge = isolated_track1_client.post(
        "/api/onboarding/analyze",
        content=huge_int_json,
        headers={**f1_hdr, "Content-Type": "application/json"},
    )
    assert r_huge.status_code == 422
    reset_analyze_rate_limits()


def test_c02_c03_explicit_null_tickets_and_system_missing_information(isolated_track1_client):
    """Verify C-02 omitted vs explicit null clearing & C-03 system-derived missing_information."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")

    create_resp = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "C02 Ticket Semantics Unit",
            "tag_line": "Initial tagline",
            "business_context": "Expansion",
            "sector": "MANUFACTURING_DEBT",
            "location": "Pune",
            "stage": "EARLY_OPERATIONS",
            "capital_target": 3000000,
            "ticket_min": 500000,
            "ticket_max": 1500000,
            "proposed_arrangement": "DEBT",
            "capital_structures": ["DEBT"],
            "missing_information": ["Need FY25 audit"],
        },
        headers=f1_hdr,
    )
    assert create_resp.status_code == 201
    vid = create_resp.json()["id"]
    assert create_resp.json()["missing_information"] == ["Need FY25 audit"]

    # Helper to mark venture VERIFIED + MatchCase APPROVED_FOR_FACILITATION + Connection reviewer_approved
    def _seed_approved_state() -> int:
        db_s = TestingSessionLocal()
        try:
            v_obj = db_s.query(Venture).filter(Venture.id == vid).first()
            mc_obj = db_s.query(MatchCase).filter(MatchCase.venture_id == vid, MatchCase.mandate_id == "mand-t1-1").first()
            assert v_obj is not None and mc_obj is not None
            v_obj.verification_status = VerificationStatus.VERIFIED
            mc_obj.review_stage = ReviewStage.APPROVED_FOR_FACILITATION
            conn_obj = db_s.query(Connection).filter(Connection.venture_id == vid).first()
            if conn_obj is None:
                conn_obj = Connection(
                    id="conn-c02-c03",
                    venture_id=vid,
                    investor_id="usr-t1-investor",
                    status=ConnectionStatus.CONNECTED,
                    requested_by=UserRole.INVESTOR,
                    investor_consent=True,
                    founder_consent=True,
                    reviewer_approved=True,
                )
                db_s.add(conn_obj)
            else:
                conn_obj.status = ConnectionStatus.CONNECTED
                conn_obj.reviewer_approved = True
            db_s.commit()
            return v_obj.version
        finally:
            db_s.close()

    # 1. Omitted ticket_min/ticket_max on PATCH and /onboarding/submit preserves existing bounds
    patch_omit = isolated_track1_client.patch(
        f"/api/ventures/{vid}",
        json={"tag_line": "Cosmetic tagline update"},
        headers=f1_hdr,
    )
    assert patch_omit.status_code == 200
    assert patch_omit.json()["ticket_min"] == 500000.0
    assert patch_omit.json()["ticket_max"] == 1500000.0

    sub_omit = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={
            "venture_id": vid,
            "answers": {
                "capital_target": 3200000,
                "proposed_arrangement": "DEBT",
            },
        },
        headers=f1_hdr,
    )
    assert sub_omit.status_code == 200
    v_after_sub_omit = isolated_track1_client.get(f"/api/ventures/{vid}", headers=f1_hdr).json()
    assert v_after_sub_omit["ticket_min"] == 500000.0
    assert v_after_sub_omit["ticket_max"] == 1500000.0

    # 2. Explicit null on /onboarding/submit clears ticket_min (does NOT silently restore 500000),
    # invalidates stale approvals, and recomputes matches
    pre_ver = _seed_approved_state()
    sub_clear_min = isolated_track1_client.post(
        "/api/onboarding/submit",
        json={
            "venture_id": vid,
            "answers": {
                "capital_target": 3200000,
                "proposed_arrangement": "DEBT",
                "ticket_min": None,
            },
        },
        headers=f1_hdr,
    )
    assert sub_clear_min.status_code == 200
    v_cleared_min = isolated_track1_client.get(f"/api/ventures/{vid}", headers=f1_hdr).json()
    assert v_cleared_min["ticket_min"] is None
    assert v_cleared_min["ticket_max"] == 1500000.0
    assert "ticket_min" not in v_cleared_min["custom_answers"]
    assert "Need FY25 audit" in v_cleared_min["missing_information"]
    assert any("ticket_min" in msg.lower() for msg in v_cleared_min["missing_information"])
    assert v_cleared_min["verification_status"] == "UNDER_REVIEW"
    assert v_cleared_min["version"] > pre_ver

    db = TestingSessionLocal()
    try:
        mc_check = db.query(MatchCase).filter(MatchCase.venture_id == vid, MatchCase.mandate_id == "mand-t1-1").first()
        conn_check = db.query(Connection).filter(Connection.id == "conn-c02-c03").first()
        assert mc_check.review_stage == ReviewStage.AWAITING_REVIEW
        assert mc_check.outcome == MatchOutcome.NEEDS_MORE_INFORMATION
        assert mc_check.venture_version == v_cleared_min["version"]
        assert conn_check.reviewer_approved is False
    finally:
        db.close()

    # 3. C-03: missing_information-only PATCH CANNOT remove system ticket-missing indicator
    patch_clear_missing = isolated_track1_client.patch(
        f"/api/ventures/{vid}",
        json={"missing_information": []},
        headers=f1_hdr,
    )
    assert patch_clear_missing.status_code == 200
    assert any("ticket_min" in msg.lower() for msg in patch_clear_missing.json()["missing_information"])

    patch_business_note = isolated_track1_client.patch(
        f"/api/ventures/{vid}",
        json={"missing_information": ["Need GST certificate"]},
        headers=f1_hdr,
    )
    assert patch_business_note.status_code == 200
    notes = patch_business_note.json()["missing_information"]
    assert "Need GST certificate" in notes
    assert any("ticket_min" in msg.lower() for msg in notes)

    patch_null_missing = isolated_track1_client.patch(
        f"/api/ventures/{vid}",
        json={"missing_information": None},
        headers=f1_hdr,
    )
    assert patch_null_missing.status_code == 200
    assert any("ticket_min" in msg.lower() for msg in patch_null_missing.json()["missing_information"])

    # 4. Restore tickets, re-approve, then clear both via PATCH /ventures/{id} with explicit null
    assert (
        isolated_track1_client.patch(
            f"/api/ventures/{vid}",
            json={"ticket_min": 500000, "ticket_max": 1500000, "missing_information": ["Need GST certificate"]},
            headers=f1_hdr,
        ).status_code
        == 200
    )
    pre_ver_2 = _seed_approved_state()
    patch_clear_both = isolated_track1_client.patch(
        f"/api/ventures/{vid}",
        json={"ticket_min": None, "ticket_max": None},
        headers=f1_hdr,
    )
    assert patch_clear_both.status_code == 200
    v_cleared_both = patch_clear_both.json()
    assert v_cleared_both["ticket_min"] is None
    assert v_cleared_both["ticket_max"] is None
    assert "Need GST certificate" in v_cleared_both["missing_information"]
    assert any("ticket_min and ticket_max" in msg.lower() for msg in v_cleared_both["missing_information"])
    assert v_cleared_both["verification_status"] == "UNDER_REVIEW"
    assert v_cleared_both["version"] > pre_ver_2


def test_c04_c06_analyzer_no_synthetic_terms_and_malformed_types(isolated_track1_client):
    """Verify C-04 zero synthetic financial defaults & C-06 malformed types / raw NaN/Infinity handling."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    reset_analyze_rate_limits()
    try:
        # C-04: Empty answers produce ZERO synthetic financial/deal defaults
        ana_empty = isolated_track1_client.post("/api/onboarding/analyze", json={"answers": {}}, headers=f1_hdr)
        assert ana_empty.status_code == 200
        body = ana_empty.json()
        blocks = body["prefilled_story_blocks"]
        assert blocks["capital_target"] is None
        assert blocks["capital_target_status"] == "MISSING_INPUT"
        assert blocks["proposed_arrangement"] is None
        assert blocks["proposed_arrangement_status"] == "MISSING_INPUT"
        assert blocks["collateral_type"] is None
        assert blocks["collateral_type_status"] == "MISSING_INPUT"
        assert blocks["offered_return_rate"] is None
        assert blocks["equity_dilution_willingness"] is None
        assert blocks["investor_involvement"] is None
        assert blocks["update_cadence"] is None
        assert blocks["three_year_goal"] is None
        assert blocks["biggest_bottleneck"] is None
        assert blocks["continuity_note"] is None
        assert blocks["use_of_funds_summary"] is None
        assert body["reality_check_chips"] == []
        assert body["detected_conflicts"] == []
        for forbidden_default in (
            "Secured Loan",
            "Unsecured",
            "Scale capacity",
            "No backup yet",
            "Silent Financial Partner",
            "Quarterly",
            "General Operations",
            "Growth & Working Capital",
        ):
            assert forbidden_default not in body["founder_summary"]

        # Canonical arrangement preserved (EQUITY stays EQUITY, not coerced to LOAN)
        ana_eq = isolated_track1_client.post(
            "/api/onboarding/analyze",
            json={"answers": {"capital_target": 2000000, "proposed_arrangement": "EQUITY"}},
            headers=f1_hdr,
        )
        assert ana_eq.status_code == 200
        assert ana_eq.json()["prefilled_story_blocks"]["proposed_arrangement"] == "EQUITY"

        # C-06: Malformed list/string/numeric types on /analyze & /submit return controlled 422 (never 500)
        reset_analyze_rate_limits()
        malformed_payloads = (
            {"core_expertise": 123},
            {"core_expertise": True},
            {"core_expertise": {"a": 1}},
            {"core_expertise": [123]},
            {"core_expertise": [None]},
            {"capital_use": 456},
            {"capital_use": [123]},
            {"three_year_goal": 123},
            {"proposed_arrangement": ["DEBT"]},
            {"collateral_type": True},
            {"offered_return_rate": -5},
        )
        for idx, bad_ans in enumerate(malformed_payloads):
            if idx % 5 == 0:
                reset_analyze_rate_limits()
            assert (
                isolated_track1_client.post(
                    "/api/onboarding/analyze",
                    json={"answers": bad_ans},
                    headers=f1_hdr,
                ).status_code
                == 422
            )
            assert (
                isolated_track1_client.post(
                    "/api/onboarding/submit",
                    json={"answers": {"capital_target": 1500000, "proposed_arrangement": "DEBT", **bad_ans}},
                    headers=f1_hdr,
                ).status_code
                == 422
            )

        # C-06: Raw NaN / Infinity JSON serialization never crashes (422) and does NOT leak sensitive submitted data
        reset_analyze_rate_limits()
        r_nan_analyze = isolated_track1_client.post(
            "/api/onboarding/analyze",
            content=b'{"answers": {"capital_target": NaN, "secret_note": "sensitive-analyze-secret"}}',
            headers={**f1_hdr, "Content-Type": "application/json"},
        )
        assert r_nan_analyze.status_code == 422
        assert "sensitive-analyze-secret" not in r_nan_analyze.text

        r_nan_submit = isolated_track1_client.post(
            "/api/onboarding/submit",
            content=b'{"answers": {"capital_target": Infinity, "secret_note": "sensitive-submit-secret"}}',
            headers={**f1_hdr, "Content-Type": "application/json"},
        )
        assert r_nan_submit.status_code == 422
        assert "sensitive-submit-secret" not in r_nan_submit.text

        r_nan_venture = isolated_track1_client.post(
            "/api/ventures",
            content=b'{"company_name": "SecretVentureName", "tag_line": "t", "business_context": "c", "sector": "MANUFACTURING", "location": "Pune", "stage": "EARLY_OPERATIONS", "capital_target": NaN}',
            headers={**f1_hdr, "Content-Type": "application/json"},
        )
        assert r_nan_venture.status_code == 422
        assert "SecretVentureName" not in r_nan_venture.text
    finally:
        reset_analyze_rate_limits()


def test_c05_rate_limiter_hardening_and_malformed_requests(isolated_track1_client, monkeypatch):
    """Verify C-05: malformed requests cannot bypass rate limit, active throttled buckets cannot silently reset."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    reset_analyze_rate_limits()
    try:
        fake_clock = [5000.0]
        monkeypatch.setattr("app.api.onboarding.time.monotonic", lambda: fake_clock[0])

        # Negative Content-Length rejected cleanly (400) and still consumes rate-limit budget
        r_neg_len = isolated_track1_client.post(
            "/api/onboarding/analyze",
            content=b'{"answers": {}}',
            headers={**f1_hdr, "Content-Type": "application/json", "Content-Length": "-5"},
        )
        assert r_neg_len.status_code == 400

        # Remaining (MAX - 1) malformed requests succeed with 422, then next malformed request is throttled with 429
        for _ in range(ANALYZE_RATE_LIMIT_MAX_REQUESTS - 1):
            r_bad = isolated_track1_client.post(
                "/api/onboarding/analyze",
                json={"answers": {"capital_target": "1,,000"}},
                headers=f1_hdr,
            )
            assert r_bad.status_code == 422

        r_throttled_malformed = isolated_track1_client.post(
            "/api/onboarding/analyze",
            json={"answers": {"capital_target": "1,,000"}},
            headers=f1_hdr,
        )
        assert r_throttled_malformed.status_code == 429
        assert int(r_throttled_malformed.headers["Retry-After"]) >= 1

        # Active throttled bucket cannot be silently reset by churn of unthrottled buckets
        reset_analyze_rate_limits()
        for _ in range(ANALYZE_RATE_LIMIT_MAX_REQUESTS):
            _enforce_analyze_rate_limit("user:attacker")
        with pytest.raises(HTTPException) as exc_info:
            _enforce_analyze_rate_limit("user:attacker")
        assert exc_info.value.status_code == 429

        for i in range(_ANALYZE_MAX_TRACKED_KEYS + 50):
            _enforce_analyze_rate_limit(f"user:churn-normal-{i}")
        assert len(_analyze_rate_buckets) <= _ANALYZE_MAX_TRACKED_KEYS

        # Attacker's throttled bucket MUST still be intact and blocked (not evicted)
        with pytest.raises(HTTPException) as exc_still_blocked:
            _enforce_analyze_rate_limit("user:attacker")
        assert exc_still_blocked.value.status_code == 429

        # When all _ANALYZE_MAX_TRACKED_KEYS buckets are actively throttled, fail closed with 429
        reset_analyze_rate_limits()
        for i in range(_ANALYZE_MAX_TRACKED_KEYS):
            for _ in range(ANALYZE_RATE_LIMIT_MAX_REQUESTS):
                _enforce_analyze_rate_limit(f"user:flood-{i}")
        assert len(_analyze_rate_buckets) == _ANALYZE_MAX_TRACKED_KEYS
        with pytest.raises(HTTPException) as exc_cap_full:
            _enforce_analyze_rate_limit("user:new-while-full")
        assert exc_cap_full.value.status_code == 429
    finally:
        reset_analyze_rate_limits()


def test_offered_return_rate_percentage_validation(isolated_track1_client):
    """Verify dedicated non-negative annual percentage parser for offered_return_rate aligned with Track T."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    reset_analyze_rate_limits()
    try:
        # 1. Missing or undecided values remain None (no fabricated 14% default)
        for empty_rate in (None, "", "   ", "UNDECIDED", "undecided"):
            assert parse_non_negative_percentage(empty_rate) is None
            r_empty = isolated_track1_client.post(
                "/api/onboarding/analyze",
                json={"answers": {"capital_target": 2000000, "offered_return_rate": empty_rate}},
                headers=f1_hdr,
            )
            assert r_empty.status_code == 200
            assert r_empty.json()["prefilled_story_blocks"]["offered_return_rate"] is None

        # 2. Valid finite non-negative rates (0..1000%) including 0 and percentage strings accepted
        reset_analyze_rate_limits()
        valid_cases = (
            (0, 0.0),
            (0.0, 0.0),
            ("0", 0.0),
            ("0%", 0.0),
            ("0% p.a.", 0.0),
            (12, 12.0),
            (12.5, 12.5),
            ("12%", 12.0),
            (" 12.5% ", 12.5),
            ("14% p.a.", 14.0),
            ("14 per annum", 14.0),
            ("1000%", 1000.0),
            (Decimal("13.25"), 13.25),
        )
        for raw_rate, expected in valid_cases:
            assert parse_non_negative_percentage(raw_rate) == expected

        for idx, (raw_rate, expected) in enumerate((
            (0, 0.0),
            ("0%", 0.0),
            ("12%", 12.0),
            ("12.5% p.a.", 12.5),
            (1000, 1000.0),
        )):
            r_ok = isolated_track1_client.post(
                "/api/onboarding/analyze",
                json={"answers": {"capital_target": 2000000, "proposed_arrangement": "DEBT", "offered_return_rate": raw_rate}},
                headers=f1_hdr,
            )
            assert r_ok.status_code == 200
            assert r_ok.json()["prefilled_story_blocks"]["offered_return_rate"] == expected

        # Explicit 0% preserved in /submit arrangement_details (never coerced to None or 14.0)
        r_sub_zero = isolated_track1_client.post(
            "/api/onboarding/submit",
            json={
                "answers": {
                    "create_new_venture": True,
                    "company_name": "Zero Interest Debt Unit",
                    "capital_target": 2000000,
                    "proposed_arrangement": "DEBT",
                    "offered_return_rate": "0%",
                }
            },
            headers=f1_hdr,
        )
        assert r_sub_zero.status_code == 200
        v_zero = isolated_track1_client.get(f"/api/ventures/{r_sub_zero.json()['venture_id']}", headers=f1_hdr).json()
        assert v_zero["arrangement_details"]["offered_return_rate"] == 0.0

        # 3. Booleans, negatives, >1000%, monthly rates, ambiguous ranges, malformed strings, non-finite & overflow rejected
        invalid_rates = (
            True,
            False,
            -1,
            -0.01,
            "-1",
            "-5%",
            1000.01,
            1001,
            "1001%",
            "2% p.m.",
            "2% per month",
            "1.5%/mo",
            "12-14%",
            "12–14%",
            "12%%",
            "%12",
            "1_2%",
            ".5%",
            "12.%",
            "+12%",
            "1e2",
            "abc",
            "NaN",
            "inf",
            "-inf",
            "Infinity",
            float("nan"),
            float("inf"),
            float("-inf"),
            10**400,
            Decimal("1e500"),
            Decimal("sNaN"),
            ["12%"],
            {"rate": 12},
        )
        for bad_rate in invalid_rates:
            with pytest.raises(ValueError):
                parse_non_negative_percentage(bad_rate)

        reset_analyze_rate_limits()
        for idx, bad_api_rate in enumerate((
            True,
            False,
            -1,
            "-5%",
            1001,
            "2% p.m.",
            "12-14%",
            "12%%",
            "NaN",
            "Infinity",
        )):
            if idx % 5 == 0:
                reset_analyze_rate_limits()
            assert (
                isolated_track1_client.post(
                    "/api/onboarding/analyze",
                    json={"answers": {"capital_target": 2000000, "offered_return_rate": bad_api_rate}},
                    headers=f1_hdr,
                ).status_code
                == 422
            )
            assert (
                isolated_track1_client.post(
                    "/api/onboarding/submit",
                    json={
                        "answers": {
                            "create_new_venture": True,
                            "capital_target": 2000000,
                            "proposed_arrangement": "DEBT",
                            "offered_return_rate": bad_api_rate,
                        }
                    },
                    headers=f1_hdr,
                ).status_code
                == 422
            )
    finally:
        reset_analyze_rate_limits()


def test_t2b01_founder_preview_non_mutating_and_confidentiality(isolated_track1_client):
    """Verify 3-mode /preview simulation never mutates consent/connections/match stages and hides RESTRICTED_REVIEWER data."""
    f1_hdr = _auth_header("usr-t1-founder-1", "FOUNDER")
    create_resp = isolated_track1_client.post(
        "/api/ventures",
        json={
            "company_name": "T2B Preview Studio",
            "tag_line": "Film slate preview test",
            "business_context": "Post-consent project details.",
            "sector": "Media & Film",
            "location": "Hyderabad",
            "stage": "PRE_PRODUCTION",
            "capital_target": 4000000,
            "ticket_min": 1000000,
            "ticket_max": 2500000,
            "proposed_arrangement": "FRACTIONAL_EQUITY_UNITS",
            "operating_track_record": {
                "annual_financials": [
                    {
                        "period": "FY24-25",
                        "revenue_inr": {"status": "PROVIDED", "value": 9000000, "confidentiality": "AUTHORIZED_INVESTOR"},
                        "net_profit_inr": {"status": "PROVIDED", "value": 1100000, "confidentiality": "POST_CONSENT"},
                    }
                ]
            },
            "custom_answers": {
                "entity_metadata": {"cin_llpin": "U92100TG2020PTC777777"},
                "founder_evidence": {
                    "claims": [
                        {
                            "claim_id": "cl-post",
                            "label": "POST_CONSENT_CLAIM_T2B",
                            "confidentiality_level": "POST_CONSENT",
                            "submission_status": "SUBMITTED",
                        },
                        {
                            "claim_id": "cl-rev",
                            "label": "RESTRICTED_REVIEWER_CLAIM_T2B",
                            "confidentiality_level": "RESTRICTED_REVIEWER",
                            "submission_status": "SUBMITTED",
                        },
                    ]
                },
            },
        },
        headers=f1_hdr,
    )
    assert create_resp.status_code == 201, create_resp.text
    vid = create_resp.json()["id"]

    db = TestingSessionLocal()
    try:
        v = db.query(Venture).filter(Venture.id == vid).first()
        assert v is not None
        v.due_diligence_findings = {
            "operational_reality": {
                "status": "VERIFIED",
                "finding": "Checked.",
                "internal_notes": "SECRET_INTERNAL_T2B01",
                "working_papers": "SECRET_WORK_PAPER_T2B01",
            }
        }
        db.commit()
        pre_conn_count = db.query(Connection).filter(Connection.venture_id == vid).count()
        pre_match_stages = {
            mc.id: mc.review_stage for mc in db.query(MatchCase).filter(MatchCase.venture_id == vid).all()
        }
        pre_ver_status = v.verification_status
    finally:
        db.close()

    pre = isolated_track1_client.get(f"/api/ventures/{vid}/preview?mode=INVESTOR_PRE_CONSENT", headers=f1_hdr)
    assert pre.status_code == 200
    pre_body = pre.json()
    assert pre_body["connection_status"] is None
    assert pre_body["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["status"] == "REDACTED_PRE_CONSENT"
    assert pre_body["custom_answers"]["entity_metadata"]["cin_llpin"] is None
    assert "SECRET_INTERNAL_T2B01" not in str(pre_body)

    post = isolated_track1_client.get(f"/api/ventures/{vid}/preview?mode=INVESTOR_POST_CONSENT", headers=f1_hdr)
    assert post.status_code == 200
    post_body = post.json()
    assert post_body["connection_status"] == "CONNECTED"
    assert post_body["connection_id"] == "preview-simulation"
    assert post_body["operating_track_record"]["annual_financials"][0]["net_profit_inr"]["value"] == 1100000
    assert post_body["custom_answers"]["founder_evidence"]["claims"][1]["status"] == "REDACTED_PRE_CONSENT"
    assert "RESTRICTED_REVIEWER_CLAIM_T2B" not in str(post_body)
    assert "SECRET_INTERNAL_T2B01" not in str(post_body)
    assert "SECRET_WORK_PAPER_T2B01" not in str(post_body)

    full = isolated_track1_client.get(f"/api/ventures/{vid}/preview?mode=FOUNDER_FULL", headers=f1_hdr)
    assert full.status_code == 200
    full_body = full.json()
    assert full_body["connection_status"] is None
    assert full_body["custom_answers"]["entity_metadata"]["cin_llpin"] == "U92100TG2020PTC777777"
    assert "SECRET_INTERNAL_T2B01" not in str(full_body)
    assert "SECRET_WORK_PAPER_T2B01" not in str(full_body)

    # Confirm preview simulation caused zero DB mutations
    db = TestingSessionLocal()
    try:
        assert db.query(Connection).filter(Connection.venture_id == vid).count() == pre_conn_count == 0
        post_match_stages = {
            mc.id: mc.review_stage for mc in db.query(MatchCase).filter(MatchCase.venture_id == vid).all()
        }
        assert post_match_stages == pre_match_stages
        v_after = db.query(Venture).filter(Venture.id == vid).first()
        assert v_after is not None and v_after.verification_status == pre_ver_status
    finally:
        db.close()
