import pytest
from unittest.mock import patch
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.services.financial_metrics_service import parse_experience_years_input
from app.api.auth import create_local_token, hash_password
from app.main import app
from app.models.database import Base, get_db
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
    assert isolated_track1_client.patch(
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
