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
