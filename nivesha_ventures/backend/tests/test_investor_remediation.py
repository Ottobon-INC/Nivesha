"""Isolated RBAC and data-integrity regression tests for DEP-13.

Covers investors.py, matches.py, and appointments.py against an isolated
per-test in-memory SQLite database with external Auth/AI/seed effects mocked.
"""

from __future__ import annotations

from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import auth as auth_module
from app.main import app
from app.models.database import Base, get_db
from tests.admin_save import save_as_admin
from app.models.models import (
    AppointmentRequest,
    AppointmentStatus,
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


@pytest.fixture()
def isolated_env(monkeypatch):
    """Provide an isolated per-test SQLite DB and disable external Auth/AI/seed side effects."""
    monkeypatch.setattr(auth_module, "supabase_client", None)
    monkeypatch.setattr(auth_module, "supabase_admin", None)

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    # Seed minimal deterministic synthetic fixtures directly (no seed_data.py side effects)
    db = TestingSessionLocal()
    try:
        pwd_hash = auth_module.hash_password("password123")
        users = [
            User(
                id="usr-inv-a",
                email="investor.a@test.local",
                password_hash=pwd_hash,
                full_name="Investor Alpha",
                role=UserRole.INVESTOR,
                firm_or_company="Alpha Capital",
            ),
            User(
                id="usr-inv-b",
                email="investor.b@test.local",
                password_hash=pwd_hash,
                full_name="Investor Beta",
                role=UserRole.INVESTOR,
                firm_or_company="Beta Ventures",
            ),
            User(
                id="usr-fnd-1",
                email="founder.one@test.local",
                password_hash=pwd_hash,
                full_name="Founder One",
                role=UserRole.FOUNDER,
                firm_or_company="Venture One Pvt Ltd",
            ),
            User(
                id="usr-fnd-2",
                email="founder.two@test.local",
                password_hash=pwd_hash,
                full_name="Founder Two",
                role=UserRole.FOUNDER,
                firm_or_company="Venture Two Pvt Ltd",
            ),
            User(
                id="usr-rev-1",
                email="reviewer@test.local",
                password_hash=pwd_hash,
                full_name="Reviewer One",
                role=UserRole.REVIEWER,
                firm_or_company="Nivesha Platform",
            ),
        ]
        db.add_all(users)

        ventures = [
            Venture(
                id="ven-pub-1",
                founder_id="usr-fnd-1",
                company_name="Coast Kitchen",
                sector="Food & Beverage",
                location="Bengaluru",
                stage="Growing / Expansion",
                capital_target=2000000.0,
                ticket_min=500000.0,
                ticket_max=2000000.0,
                capital_structures=["LOAN"],
                proposed_arrangement="LOAN",
                verification_status=VerificationStatus.VERIFIED,
                operating_track_record={"tenure_months": 36},
                version=1,
            ),
            Venture(
                id="ven-pub-2",
                founder_id="usr-fnd-2",
                company_name="CloudLedger Tech",
                sector="Technology",
                location="Hyderabad",
                stage="Early-stage",
                capital_target=5000000.0,
                ticket_min=1000000.0,
                ticket_max=5000000.0,
                capital_structures=["EQUITY"],
                proposed_arrangement="EQUITY",
                verification_status=VerificationStatus.PARTIALLY_VERIFIED,
                operating_track_record={"tenure_months": 18},
                version=1,
            ),
            Venture(
                id="ven-draft-1",
                founder_id="usr-fnd-2",
                company_name="Stealth Draft Co",
                sector="FinTech",
                location="Mumbai",
                stage="Pre-Revenue / Idea",
                capital_target=1000000.0,
                ticket_min=250000.0,
                ticket_max=1000000.0,
                capital_structures=["EQUITY"],
                proposed_arrangement="EQUITY",
                verification_status=VerificationStatus.DRAFT,
                version=1,
            ),
        ]
        db.add_all(ventures)

        mandates = [
            InvestorMandate(
                id="man-inv-a",
                investor_id="usr-inv-a",
                firm_name="Alpha Capital",
                target_sectors=["Food & Beverage"],
                mandatory_sectors=["Food & Beverage"],
                target_stages=["Growing / Expansion", "Established"],
                locations=["Bengaluru", "India"],
                ticket_min=1000000.0,
                ticket_max=5000000.0,
                acceptable_structures=["LOAN"],
                accepted_arrangements=["LOAN"],
                mandatory_arrangements=["LOAN"],
                version=1,
            ),
            InvestorMandate(
                id="man-inv-b",
                investor_id="usr-inv-b",
                firm_name="Beta Ventures",
                target_sectors=["Technology"],
                mandatory_sectors=["Technology"],
                target_stages=["Early-stage", "Seed"],
                locations=["Hyderabad", "India"],
                ticket_min=2000000.0,
                ticket_max=10000000.0,
                acceptable_structures=["EQUITY"],
                accepted_arrangements=["EQUITY"],
                mandatory_arrangements=["EQUITY"],
                version=1,
            ),
        ]
        db.add_all(mandates)

        match_cases = [
            MatchCase(
                id="mc-approved-a1",
                venture_id="ven-pub-1",
                mandate_id="man-inv-a",
                venture_version=1,
                mandate_version=1,
                outcome=MatchOutcome.POTENTIALLY_SUITABLE,
                review_stage=ReviewStage.APPROVED_FOR_FACILITATION,
            ),
            MatchCase(
                id="mc-awaiting-b2",
                venture_id="ven-pub-2",
                mandate_id="man-inv-b",
                venture_version=1,
                mandate_version=1,
                outcome=MatchOutcome.POTENTIALLY_SUITABLE,
                review_stage=ReviewStage.AWAITING_REVIEW,
            ),
            MatchCase(
                id="mc-unsuitable-b1",
                venture_id="ven-pub-1",
                mandate_id="man-inv-b",
                venture_version=1,
                mandate_version=1,
                outcome=MatchOutcome.UNSUITABLE,
                review_stage=ReviewStage.AWAITING_REVIEW,
            ),
            MatchCase(
                id="mc-closed-a1",
                venture_id="ven-pub-2",
                mandate_id="man-inv-a",
                venture_version=1,
                mandate_version=1,
                outcome=MatchOutcome.POTENTIALLY_SUITABLE,
                review_stage=ReviewStage.CLOSED,
            ),
        ]
        db.add_all(match_cases)
        db.commit()
    finally:
        db.close()

    def override_get_db():
        db_sess = TestingSessionLocal()
        try:
            yield db_sess
        finally:
            db_sess.close()

    previous_override = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override_get_db
    try:
        client = TestClient(app)
        yield client, TestingSessionLocal
    finally:
        if previous_override is None:
            app.dependency_overrides.pop(get_db, None)
        else:
            app.dependency_overrides[get_db] = previous_override
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def _headers(user_id: str, role: UserRole) -> dict[str, str]:
    token = auth_module.create_local_token(user_id, role.value)
    return {"Authorization": f"Bearer {token}"}


# --- Positive Flows Per Role & Ownership Isolation ---


def test_mandate_read_and_update_positive_and_cross_role_denials(isolated_env):
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    fnd_1 = _headers("usr-fnd-1", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Investor A sees only own mandate; Investor B sees only own mandate; Reviewer sees all
    resp_a = client.get("/api/mandates", headers=inv_a)
    assert resp_a.status_code == 200
    assert [m["id"] for m in resp_a.json()] == ["man-inv-a"]

    resp_b = client.get("/api/mandates", headers=inv_b)
    assert resp_b.status_code == 200
    assert [m["id"] for m in resp_b.json()] == ["man-inv-b"]

    resp_rev = client.get("/api/mandates", headers=rev_1)
    assert resp_rev.status_code == 200
    assert {m["id"] for m in resp_rev.json()} == {"man-inv-a", "man-inv-b"}

    # Founders denied access to private mandates (list, /me, /investor-profile, PATCH /me)
    assert client.get("/api/mandates", headers=fnd_1).status_code == 403
    assert client.get("/api/mandates/me", headers=fnd_1).status_code == 403
    assert client.get("/api/mandates/investor-profile", headers=fnd_1).status_code == 403
    assert (
        client.patch(
            "/api/mandates/me",
            json={"firm_name": "Spoofed", "investor_id": "usr-inv-a"},
            headers=fnd_1,
        ).status_code
        == 403
    )

    # Reviewer cannot modify an investor mandate via /me
    assert (
        client.patch(
            "/api/mandates/me",
            json={"firm_name": "Reviewer Override"},
            headers=rev_1,
        ).status_code
        == 403
    )

    # Investor A PATCH /me updates only own mandate even if investor_id is smuggled in JSON
    patch_ok = client.patch(
        "/api/mandates/me",
        json={
            "firm_name": "Alpha Capital Updated",
            "ticket_min": 1000000,
            "ticket_max": 4000000,
            "investor_id": "usr-inv-b",
        },
        headers=inv_a,
    )
    assert patch_ok.status_code == 200
    assert patch_ok.json()["investor_id"] == "usr-inv-a"

    db = SessionLocal()
    try:
        man_b = db.query(InvestorMandate).filter(InvestorMandate.id == "man-inv-b").first()
        assert man_b.firm_name == "Beta Ventures"
        assert man_b.version == 1
    finally:
        db.close()

    # Mocked AI onboarding submit stays strictly scoped to the caller's investor account
    with patch(
        "app.services.ai_service.AIAssistantService.analyze_investor_onboarding",
        return_value={
            "extracted_preferences": {},
            "proposed_mandate": {
                "target_sectors": ["Food & Beverage"],
                "target_stages": ["Growing / Expansion"],
                "locations": ["Bengaluru"],
                "ticket_min": 1000000.0,
                "ticket_max": 3000000.0,
                "accepted_arrangements": ["LOAN"],
            },
            "detected_conflicts": [],
            "terminology_notes": [],
            "investor_summary": "Mocked summary",
            "suitability_disclaimer": "Mocked disclaimer",
        },
    ):
        assert (
            client.post(
                "/api/mandates/onboarding/submit",
                json={"answers": {"investor_type": "Angel"}},
                headers=fnd_1,
            ).status_code
            == 403
        )
        ok_onb = client.post(
            "/api/mandates/onboarding/submit",
            json={"answers": {"investor_type": "Angel"}},
            headers=inv_b,
        )
        assert ok_onb.status_code == 200
        assert ok_onb.json()["mandate"]["investor_id"] == "usr-inv-b"


# --- Match Case Read, Run, and Transition Matrix ---


def test_match_case_read_and_run_rbac_and_draft_protection(isolated_env):
    client, _ = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    fnd_1 = _headers("usr-fnd-1", UserRole.FOUNDER)
    fnd_2 = _headers("usr-fnd-2", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Read scoping on GET /api/matches/{id}: participants and reviewer allowed; non-participants 404
    assert client.get("/api/matches/mc-approved-a1", headers=inv_a).status_code == 200
    assert client.get("/api/matches/mc-approved-a1", headers=fnd_1).status_code == 200
    assert client.get("/api/matches/mc-approved-a1", headers=rev_1).status_code == 200
    assert client.get("/api/matches/mc-approved-a1", headers=inv_b).status_code == 404
    assert client.get("/api/matches/mc-approved-a1", headers=fnd_2).status_code == 404

    # List scoping on GET /api/matches: never leaks cross-investor or cross-founder cases
    list_a = {c["id"] for c in client.get("/api/matches", headers=inv_a).json()}
    assert list_a == {"mc-approved-a1", "mc-closed-a1"}
    list_f1 = {c["id"] for c in client.get("/api/matches", headers=fnd_1).json()}
    assert list_f1 == {"mc-approved-a1", "mc-unsuitable-b1"}

    # Investor A can run matching on own mandate against published venture, NOT Investor B's mandate
    ok_run = client.post(
        "/api/matches/run",
        json={"venture_id": "ven-pub-1", "mandate_id": "man-inv-a"},
        headers=inv_a,
    )
    assert ok_run.status_code == 200
    assert (
        client.post(
            "/api/matches/run",
            json={"venture_id": "ven-pub-1", "mandate_id": "man-inv-b"},
            headers=inv_a,
        ).status_code
        == 403
    )
    # Founder cannot invoke /matches/run
    assert (
        client.post(
            "/api/matches/run",
            json={"venture_id": "ven-pub-1"},
            headers=fnd_1,
        ).status_code
        == 403
    )
    # Investor cannot run matching on DRAFT venture and DRAFT venture is excluded from recommended
    assert (
        client.post(
            "/api/matches/run",
            json={"venture_id": "ven-draft-1"},
            headers=inv_b,
        ).status_code
        == 403
    )
    rec_ids = {
        r["venture_id"]
        for r in client.get("/api/matches/recommended", params={"limit": 20}, headers=inv_b).json()
    }
    assert "ven-draft-1" not in rec_ids


def test_match_review_transitions_409_and_unsuitable_stale_rejection_no_mutation(isolated_env):
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    fnd_1 = _headers("usr-fnd-1", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Non-reviewer review attempts denied with 403 and zero DB mutation
    for h in (inv_a, fnd_1):
        assert (
            client.patch(
                "/api/matches/mc-awaiting-b2/review",
                params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
                headers=h,
            ).status_code
            == 403
        )

    # Invalid state transitions rejected with 409 and zero DB mutation
    assert (
        client.patch(
            "/api/matches/mc-closed-a1/review",
            params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
            headers=rev_1,
        ).status_code
        == 409
    )
    assert (
        client.patch(
            "/api/matches/mc-awaiting-b2/review",
            params={"stage": ReviewStage.APPOINTMENT_SCHEDULED.value},
            headers=rev_1,
        ).status_code
        == 409
    )

    # UNSUITABLE and NEEDS_MORE_INFORMATION match approval rejected without DB mutation
    assert (
        client.patch(
            "/api/matches/mc-unsuitable-b1/review",
            params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
            headers=rev_1,
        ).status_code
        == 400
    )

    db = SessionLocal()
    try:
        mc_needs_info = MatchCase(
            id="mc-needs-info-01",
            venture_id="ven-pub-1",
            mandate_id="man-inv-a",
            venture_version=1,
            mandate_version=1,
            outcome=MatchOutcome.NEEDS_MORE_INFORMATION,
            review_stage=ReviewStage.AWAITING_REVIEW,
        )
        db.add(mc_needs_info)
        db.commit()
    finally:
        db.close()

    assert (
        client.patch(
            "/api/matches/mc-needs-info-01/review",
            params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
            headers=rev_1,
        ).status_code
        == 400
    )

    # Stale match approval rejected without DB mutation
    db = SessionLocal()
    try:
        ven2 = db.query(Venture).filter(Venture.id == "ven-pub-2").first()
        ven2.version += 1
        db.commit()
    finally:
        db.close()

    assert (
        client.patch(
            "/api/matches/mc-awaiting-b2/review",
            params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
            headers=rev_1,
        ).status_code
        == 400
    )

    # Assert none of the rejected calls mutated any MatchCase row
    db = SessionLocal()
    try:
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-closed-a1").first().review_stage
            == ReviewStage.CLOSED
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-unsuitable-b1").first().review_stage
            == ReviewStage.AWAITING_REVIEW
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-needs-info-01").first().review_stage
            == ReviewStage.AWAITING_REVIEW
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first().review_stage
            == ReviewStage.AWAITING_REVIEW
        )
        # Restore version and verify valid reviewer transition succeeds
        ven2 = db.query(Venture).filter(Venture.id == "ven-pub-2").first()
        ven2.version = 1
        db.commit()
    finally:
        db.close()

    ok_rev = client.patch(
        "/api/matches/mc-awaiting-b2/review",
        params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
        headers=rev_1,
    )
    assert ok_rev.status_code == 200
    assert ok_rev.json()["review_stage"] == ReviewStage.APPROVED_FOR_FACILITATION.value


# --- Appointment Creation, Linkage, Confirmation & No-Mutation Guards ---


def test_appointment_linkage_participant_and_match_eligibility_guards(isolated_env):
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    fnd_2 = _headers("usr-fnd-2", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    base = {
        "venture_id": "ven-pub-1",
        "meeting_purpose": "Intro Diligence Call",
        "sharing_scope": "Summary",
        "preferred_times": ["Mon 11:00 IST"],
    }

    # Missing match_case_id rejected (arbitrary investor selection eliminated)
    assert client.post("/api/appointments", json=base, headers=inv_a).status_code == 400
    assert client.post("/api/appointments", json=base, headers=rev_1).status_code == 400

    # Non-participant investor, unrelated founder, and non-participant reviewer denied (403)
    for caller in (inv_b, fnd_2, rev_1):
        assert (
            client.post(
                "/api/appointments",
                json={**base, "match_case_id": "mc-approved-a1"},
                headers=caller,
            ).status_code
            == 403
        )

    # Mismatched venture_id vs match_case_id rejected (400)
    assert (
        client.post(
            "/api/appointments",
            json={**base, "venture_id": "ven-pub-2", "match_case_id": "mc-approved-a1"},
            headers=inv_a,
        ).status_code
        == 400
    )

    # Unapproved match case (AWAITING_REVIEW) rejected (409)
    assert (
        client.post(
            "/api/appointments",
            json={**base, "venture_id": "ven-pub-2", "match_case_id": "mc-awaiting-b2"},
            headers=inv_b,
        ).status_code
        == 409
    )

    # UNSUITABLE match case rejected (400)
    assert (
        client.post(
            "/api/appointments",
            json={**base, "match_case_id": "mc-unsuitable-b1"},
            headers=inv_b,
        ).status_code
        == 400
    )

    # Stale approved match case rejected (400)
    db = SessionLocal()
    try:
        ven1 = db.query(Venture).filter(Venture.id == "ven-pub-1").first()
        ven1.version += 1
        db.commit()
    finally:
        db.close()

    assert (
        client.post(
            "/api/appointments",
            json={**base, "match_case_id": "mc-approved-a1"},
            headers=inv_a,
        ).status_code
        == 400
    )

    db = SessionLocal()
    try:
        assert db.query(AppointmentRequest).count() == 0
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.APPROVED_FOR_FACILITATION
        )
    finally:
        db.close()


def test_appointment_positive_lifecycle_and_reviewer_only_confirmation(isolated_env):
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    fnd_1 = _headers("usr-fnd-1", UserRole.FOUNDER)
    fnd_2 = _headers("usr-fnd-2", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Matched founder requests appointment using approved non-stale MatchCase;
    # founder_id and investor_id are derived strictly from mc-approved-a1.
    create_resp = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Unit Economics Review",
            "sharing_scope": "Full Brief",
            "preferred_times": ["Thu 15:00 IST"],
        },
        headers=fnd_1,
    )
    assert create_resp.status_code == 200
    appt = create_resp.json()
    appt_id = appt["id"]
    assert appt["founder_id"] == "usr-fnd-1"
    assert appt["investor_id"] == "usr-inv-a"
    assert appt["requested_by"] == UserRole.FOUNDER.value

    # Appointment list visibility: only participants and reviewer see it
    assert [a["id"] for a in client.get("/api/appointments", headers=inv_a).json()] == [appt_id]
    assert [a["id"] for a in client.get("/api/appointments", headers=fnd_1).json()] == [appt_id]
    assert client.get("/api/appointments", headers=inv_b).json() == []
    assert client.get("/api/appointments", headers=fnd_2).json() == []

    # Non-participant investor/founder receives 404 (no existence leak); participant non-reviewer gets 403
    for h in (inv_b, fnd_2):
        assert (
            client.patch(
                f"/api/appointments/{appt_id}/status",
                params={"status": AppointmentStatus.CONFIRMED_SIMULATED.value},
                headers=h,
            ).status_code
            == 404
        )
    for h in (inv_a, fnd_1):
        assert (
            client.patch(
                f"/api/appointments/{appt_id}/status",
                params={"status": AppointmentStatus.CONFIRMED_SIMULATED.value},
                headers=h,
            ).status_code
            == 403
        )

    db = SessionLocal()
    try:
        assert (
            db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_id).first().status
            == AppointmentStatus.REQUESTED
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.APPOINTMENT_REQUESTED
        )
    finally:
        db.close()

    # Reviewer declines first appointment -> MatchCase returns to APPROVED_FOR_FACILITATION if still eligible
    decline_resp = client.patch(
        f"/api/appointments/{appt_id}/status",
        params={"status": AppointmentStatus.DECLINED.value},
        headers=rev_1,
    )
    assert decline_resp.status_code == 200
    assert decline_resp.json()["status"] == AppointmentStatus.DECLINED.value

    db = SessionLocal()
    try:
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.APPROVED_FOR_FACILITATION
        )
    finally:
        db.close()

    # A new appointment request can now be submitted for the reopened MatchCase
    re_req = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Rescheduled Unit Economics Review",
            "sharing_scope": "Full Brief",
            "preferred_times": ["Fri 11:00 IST"],
        },
        headers=inv_a,
    )
    assert re_req.status_code == 200
    appt_id_2 = re_req.json()["id"]
    assert re_req.json()["requested_by"] == UserRole.INVESTOR.value

    # Reviewer confirmation succeeds and updates MatchCase.review_stage -> APPOINTMENT_SCHEDULED
    confirm_resp = client.patch(
        f"/api/appointments/{appt_id_2}/status",
        params={"status": AppointmentStatus.CONFIRMED_SIMULATED.value},
        headers=rev_1,
    )
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["status"] == AppointmentStatus.CONFIRMED_SIMULATED.value

    # Re-transitioning a CONFIRMED_SIMULATED appointment -> 409 and zero DB mutation
    assert (
        client.patch(
            f"/api/appointments/{appt_id_2}/status",
            params={"status": AppointmentStatus.DECLINED.value},
            headers=rev_1,
        ).status_code
        == 409
    )

    db = SessionLocal()
    try:
        assert (
            db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_id_2).first().status
            == AppointmentStatus.CONFIRMED_SIMULATED
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.APPOINTMENT_SCHEDULED
        )
    finally:
        db.close()


def test_recompute_on_patch_mandate_resets_approval_and_blocks_appointment_6a(isolated_env):
    """6a: approve -> PATCH /mandates/me -> case is AWAITING_REVIEW with refreshed version -> POST /appointments 409."""
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Confirm baseline approved case & capture unrelated row states
    mc_before = client.get("/api/matches/mc-approved-a1", headers=inv_a).json()
    assert mc_before["review_stage"] == ReviewStage.APPROVED_FOR_FACILITATION.value
    assert mc_before["mandate_version"] == 1

    # Investor A updates mandate via real PATCH /api/mandates/me (same transaction recompute)
    patch_a = client.patch(
        "/api/mandates/me",
        json={"firm_name": "Alpha Capital Updated", "ticket_max": 4500000.0},
        headers=inv_a,
    )
    assert patch_a.status_code == 200
    assert patch_a.json()["version"] == 2

    # MatchCase has refreshed mandate_version == 2 and reset review_stage == AWAITING_REVIEW
    mc_after = client.get("/api/matches/mc-approved-a1", headers=inv_a).json()
    assert mc_after["mandate_version"] == 2
    assert mc_after["review_stage"] == ReviewStage.AWAITING_REVIEW.value

    # Appointment request is now rejected with 409 (not APPROVED_FOR_FACILITATION)
    appt_resp = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Post-Edit Call",
            "preferred_times": ["Mon 10:00 IST"],
        },
        headers=inv_a,
    )
    assert appt_resp.status_code == 409

    # Unrelated rows (Investor B's mandate/match cases and Investor A's CLOSED case) unchanged
    db = SessionLocal()
    try:
        assert db.query(AppointmentRequest).count() == 0
        assert db.query(InvestorMandate).filter(InvestorMandate.id == "man-inv-b").first().version == 1
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first().review_stage
            == ReviewStage.AWAITING_REVIEW
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-closed-a1").first().review_stage
            == ReviewStage.CLOSED
        )
    finally:
        db.close()

    # Reviewer can still explicitly re-approve now-refreshed MatchCase via /review (not stale)
    reapprove = client.patch(
        "/api/matches/mc-approved-a1/review",
        params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
        headers=rev_1,
    )
    assert reapprove.status_code == 200
    assert reapprove.json()["review_stage"] == ReviewStage.APPROVED_FOR_FACILITATION.value


def test_recompute_on_onboarding_submit_resets_approval_6b(isolated_env):
    """6b: approve -> POST /mandates/onboarding/submit (AI mocked) -> case is AWAITING_REVIEW."""
    client, SessionLocal = isolated_env
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Approve mc-awaiting-b2 via real reviewer endpoint
    approve_b = client.patch(
        "/api/matches/mc-awaiting-b2/review",
        params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
        headers=rev_1,
    )
    assert approve_b.status_code == 200
    assert approve_b.json()["review_stage"] == ReviewStage.APPROVED_FOR_FACILITATION.value

    with patch(
        "app.services.ai_service.AIAssistantService.analyze_investor_onboarding",
        return_value={
            "extracted_preferences": {},
            "proposed_mandate": {
                "target_sectors": ["Technology"],
                "mandatory_sectors": ["Technology"],
                "target_stages": ["Early-stage"],
                "locations": ["Hyderabad"],
                "ticket_min": 2000000.0,
                "ticket_max": 8000000.0,
                "accepted_arrangements": ["EQUITY"],
                "mandatory_arrangements": ["EQUITY"],
            },
            "detected_conflicts": [],
            "terminology_notes": [],
            "investor_summary": "Mocked onboarding summary",
            "suitability_disclaimer": "Mocked disclaimer",
        },
    ):
        sub_resp = client.post(
            "/api/mandates/onboarding/submit",
            json={"answers": {"investor_type": "VC"}},
            headers=inv_b,
        )
        assert sub_resp.status_code == 200
        assert sub_resp.json()["mandate"]["version"] == 2

    db = SessionLocal()
    try:
        mc_b2 = db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first()
        assert mc_b2.mandate_version == 2
        assert mc_b2.review_stage == ReviewStage.AWAITING_REVIEW
        # Unrelated Investor A rows remain untouched
        assert db.query(InvestorMandate).filter(InvestorMandate.id == "man-inv-a").first().version == 1
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.APPROVED_FOR_FACILITATION
        )
    finally:
        db.close()


def test_recompute_on_patch_mandate_declines_open_appointment_6c(isolated_env):
    """6c: approve -> appointment REQUESTED -> PATCH /mandates/me -> appointment DECLINED, case AWAITING_REVIEW."""
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Approve mc-awaiting-b2 as an unrelated approved MatchCase with an open appointment for Investor B
    assert (
        client.patch(
            "/api/matches/mc-awaiting-b2/review",
            params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
            headers=rev_1,
        ).status_code
        == 200
    )
    appt_b_resp = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-2",
            "match_case_id": "mc-awaiting-b2",
            "meeting_purpose": "Investor B Control Call",
            "preferred_times": ["Wed 14:00 IST"],
        },
        headers=inv_b,
    )
    assert appt_b_resp.status_code == 200
    appt_b_id = appt_b_resp.json()["id"]

    # Investor A creates open REQUESTED appointment on approved mc-approved-a1
    appt_a_resp = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Investor A Intro Call",
            "preferred_times": ["Thu 11:00 IST"],
        },
        headers=inv_a,
    )
    assert appt_a_resp.status_code == 200
    appt_a_id = appt_a_resp.json()["id"]

    # Investor A updates own mandate via PATCH /api/mandates/me
    patch_a = client.patch(
        "/api/mandates/me",
        json={"firm_name": "Alpha Capital Changed", "ticket_max": 4800000.0},
        headers=inv_a,
    )
    assert patch_a.status_code == 200
    assert patch_a.json()["version"] == 2

    db = SessionLocal()
    try:
        mc_a1 = db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first()
        appt_a = db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_a_id).first()
        assert mc_a1.mandate_version == 2
        assert mc_a1.review_stage == ReviewStage.AWAITING_REVIEW
        assert appt_a.status == AppointmentStatus.DECLINED
        assert "Invalidated: match data changed" in (appt_a.notes or "")

        # Unrelated Investor B match case & open appointment remain untouched
        mc_b2 = db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first()
        appt_b = db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_b_id).first()
        assert mc_b2.review_stage == ReviewStage.APPOINTMENT_REQUESTED
        assert appt_b.status == AppointmentStatus.REQUESTED
    finally:
        db.close()


def test_founder_venture_patch_stale_blocks_facilitation_and_review_blocks_appt_stages_6d_6e(isolated_env):
    """6d / DEP-05: verify all 6 invalidation, auto-recompute, re-approval, genuine-stale, and isolation invariants.
    6e: /review directly moving to APPOINTMENT_REQUESTED or APPOINTMENT_SCHEDULED rejected with 409."""
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    fnd_1 = _headers("usr-fnd-1", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # 6e: Reviewer cannot set APPOINTMENT_REQUESTED or APPOINTMENT_SCHEDULED via /review (409, no mutation)
    for target_stage in (ReviewStage.APPOINTMENT_REQUESTED, ReviewStage.APPOINTMENT_SCHEDULED):
        assert (
            client.patch(
                "/api/matches/mc-approved-a1/review",
                params={"stage": target_stage.value},
                headers=rev_1,
            ).status_code
            == 409
        )
        assert (
            client.patch(
                "/api/matches/mc-awaiting-b2/review",
                params={"stage": target_stage.value},
                headers=rev_1,
            ).status_code
            == 409
        )

    # Seed active connection & open appointment for ven-pub-1 plus unrelated ven-pub-2 / Investor B control records
    db = SessionLocal()
    try:
        conn_a1 = Connection(
            id="conn-dep05-a1",
            venture_id="ven-pub-1",
            investor_id="usr-inv-a",
            status=ConnectionStatus.CONNECTED,
            requested_by=UserRole.INVESTOR,
            investor_consent=True,
            founder_consent=True,
            reviewer_approved=True,
        )
        appt_open_a1 = AppointmentRequest(
            id="appt-dep05-open-a1",
            match_case_id="mc-approved-a1",
            venture_id="ven-pub-1",
            investor_id="usr-inv-a",
            founder_id="usr-fnd-1",
            requested_by=UserRole.INVESTOR,
            meeting_purpose="Initial Review Call",
            sharing_scope="Standard pre-meeting diligence",
            preferred_times=["Wed 11:00 IST"],
            status=AppointmentStatus.REQUESTED,
        )
        conn_b2 = Connection(
            id="conn-dep05-b2",
            venture_id="ven-pub-2",
            investor_id="usr-inv-b",
            status=ConnectionStatus.CONNECTED,
            requested_by=UserRole.INVESTOR,
            investor_consent=True,
            founder_consent=True,
            reviewer_approved=True,
        )
        appt_open_b2 = AppointmentRequest(
            id="appt-dep05-open-b2",
            match_case_id="mc-awaiting-b2",
            venture_id="ven-pub-2",
            investor_id="usr-inv-b",
            founder_id="usr-fnd-2",
            requested_by=UserRole.INVESTOR,
            meeting_purpose="Unrelated Call",
            sharing_scope="Standard pre-meeting diligence",
            preferred_times=["Thu 15:00 IST"],
            status=AppointmentStatus.REQUESTED,
        )
        db.add_all([conn_a1, appt_open_a1, conn_b2, appt_open_b2])
        db.commit()
    finally:
        db.close()

    # Invariant 1 & 2 (DEP-05): Founder material edit bumps version, invalidates prior approvals
    # (review_stage -> AWAITING_REVIEW, verification_status -> UNDER_REVIEW, reviewer_approved -> False,
    # open appointments declined), and recomputes match versions WITHOUT restoring approval or confidential access.
    patch_v = client.patch(
        "/api/ventures/ven-pub-1",
        json={"capital_target": 2500000.0},
        headers=fnd_1,
    )
    assert patch_v.status_code == 200
    assert patch_v.json()["version"] == 2
    assert patch_v.json()["verification_status"] == VerificationStatus.UNDER_REVIEW.value

    db = SessionLocal()
    try:
        v1 = db.query(Venture).filter(Venture.id == "ven-pub-1").first()
        mc_a1 = db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first()
        conn_a1 = db.query(Connection).filter(Connection.id == "conn-dep05-a1").first()
        appt_a1 = db.query(AppointmentRequest).filter(AppointmentRequest.id == "appt-dep05-open-a1").first()

        assert v1.version == 2
        assert v1.verification_status == VerificationStatus.UNDER_REVIEW
        assert mc_a1.venture_version == 2
        assert mc_a1.mandate_version == 1
        assert mc_a1.outcome == MatchOutcome.POTENTIALLY_SUITABLE
        assert mc_a1.review_stage == ReviewStage.AWAITING_REVIEW
        assert conn_a1.reviewer_approved is False
        assert conn_a1.status == ConnectionStatus.REQUESTED
        assert appt_a1.status == AppointmentStatus.DECLINED
    finally:
        db.close()

    # Pre-consent confidentiality must be re-enforced immediately for Investor A
    # (the venture is back under review, so an investor without an approved connection cannot open it)
    assert client.get("/api/ventures/ven-pub-1", headers=inv_a).status_code == 403

    # Invariant 3: POST /api/appointments on invalidated mc-approved-a1 stays blocked (409) until Reviewer re-approves
    blocked_appt = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Post Venture Edit Call",
            "preferred_times": ["Fri 16:00 IST"],
        },
        headers=inv_a,
    )
    assert blocked_appt.status_code == 409

    # Invariant 4: Explicit Reviewer re-approval of the freshly recomputed match succeeds (200) and unblocks bookings
    reapprove = client.patch(
        "/api/matches/mc-approved-a1/review",
        params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
        headers=rev_1,
    )
    assert reapprove.status_code == 200
    assert reapprove.json()["review_stage"] == ReviewStage.APPROVED_FOR_FACILITATION.value

    # ...once the reviewer has also published the edited venture again
    booking = {
        "venture_id": "ven-pub-1",
        "match_case_id": "mc-approved-a1",
        "meeting_purpose": "Before venture is published again",
        "preferred_times": ["Mon 10:00 IST"],
    }
    assert client.post("/api/appointments", json=booking, headers=inv_a).status_code == 400
    republish = save_as_admin(
        client,
        "/api/ventures/ven-pub-1",
        json={"verification_status": "PARTIALLY_VERIFIED"},
        headers=rev_1,
    )
    assert republish.status_code == 200
    inv_v1_detail = client.get("/api/ventures/ven-pub-1", headers=inv_a)
    assert inv_v1_detail.status_code == 200
    assert inv_v1_detail.json()["connection_status"] == ConnectionStatus.REQUESTED.value
    # Publishing is a new venture version, so the match is approved once more against it
    assert client.patch(
        "/api/matches/mc-approved-a1/review",
        params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
        headers=rev_1,
    ).status_code == 200

    rebooked_appt = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Post Re-approval Call",
            "preferred_times": ["Mon 10:00 IST"],
        },
        headers=inv_a,
    )
    assert rebooked_appt.status_code == 200
    rebooked_id = rebooked_appt.json()["id"]

    # Invariant 5: Genuinely stale MatchCases (mc.venture_version != v.version) return 400 on both
    # /review (when approving for facilitation) and POST /appointments, with zero DB mutation
    db = SessionLocal()
    try:
        stale_mc_review = MatchCase(
            id="mc-genuinely-stale-review",
            venture_id="ven-pub-1",
            mandate_id="man-inv-a",
            venture_version=1,
            mandate_version=1,
            outcome=MatchOutcome.POTENTIALLY_SUITABLE,
            review_stage=ReviewStage.AWAITING_REVIEW,
        )
        stale_mc_appt = MatchCase(
            id="mc-genuinely-stale-appt",
            venture_id="ven-pub-1",
            mandate_id="man-inv-a",
            venture_version=1,
            mandate_version=1,
            outcome=MatchOutcome.POTENTIALLY_SUITABLE,
            review_stage=ReviewStage.APPROVED_FOR_FACILITATION,
        )
        db.add_all([stale_mc_review, stale_mc_appt])
        db.commit()
    finally:
        db.close()

    stale_review = client.patch(
        "/api/matches/mc-genuinely-stale-review/review",
        params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
        headers=rev_1,
    )
    assert stale_review.status_code == 400

    stale_appt = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-genuinely-stale-appt",
            "meeting_purpose": "Stale Version Call",
            "preferred_times": ["Tue 15:00 IST"],
        },
        headers=inv_a,
    )
    assert stale_appt.status_code == 400

    # Invariant 6: Genuinely stale matches were not mutated, and unrelated ven-pub-2 / Investor B stay untouched
    db = SessionLocal()
    try:
        stale_rev_row = db.query(MatchCase).filter(MatchCase.id == "mc-genuinely-stale-review").first()
        stale_app_row = db.query(MatchCase).filter(MatchCase.id == "mc-genuinely-stale-appt").first()
        assert stale_rev_row.review_stage == ReviewStage.AWAITING_REVIEW
        assert stale_rev_row.venture_version == 1
        assert stale_app_row.review_stage == ReviewStage.APPROVED_FOR_FACILITATION
        assert stale_app_row.venture_version == 1
        assert (
            db.query(AppointmentRequest)
            .filter(AppointmentRequest.match_case_id.in_(["mc-genuinely-stale-review", "mc-genuinely-stale-appt"]))
            .count()
            == 0
        )

        # Clean assertion on unrelated ven-pub-2 & Investor B
        v2 = db.query(Venture).filter(Venture.id == "ven-pub-2").first()
        mc_b2 = db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first()
        conn_b2 = db.query(Connection).filter(Connection.id == "conn-dep05-b2").first()
        appt_b2 = db.query(AppointmentRequest).filter(AppointmentRequest.id == "appt-dep05-open-b2").first()

        assert v2.version == 1
        assert v2.verification_status == VerificationStatus.PARTIALLY_VERIFIED
        assert mc_b2.review_stage == ReviewStage.AWAITING_REVIEW
        assert mc_b2.venture_version == 1
        assert conn_b2.reviewer_approved is True
        assert conn_b2.status == ConnectionStatus.CONNECTED
        assert appt_b2.status == AppointmentStatus.REQUESTED

        # Total appointments: seeded open-a1 (DECLINED), seeded open-b2 (REQUESTED), rebooked_id (REQUESTED)
        assert {
            row.id
            for row in db.query(AppointmentRequest).all()
        } == {"appt-dep05-open-a1", "appt-dep05-open-b2", rebooked_id}
    finally:
        db.close()


# --- Round 4: Review / Appointment Stage Consistency ---


def test_draft_to_approved_returns_409_no_mutation(isolated_env):
    """Round 4: DRAFT -> APPROVED_FOR_FACILITATION is forbidden (409), must pass through AWAITING_REVIEW."""
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Insert a new published venture with no existing MatchCase so POST /matches/run creates a DRAFT case
    db = SessionLocal()
    try:
        v3 = Venture(
            id="ven-pub-3",
            founder_id="usr-fnd-2",
            company_name="FreshBite Outlets",
            sector="Food & Beverage",
            location="Bengaluru",
            stage="Growing / Expansion",
            capital_target=2000000.0,
            capital_structures=["LOAN"],
            proposed_arrangement="LOAN",
            verification_status=VerificationStatus.VERIFIED,
            operating_track_record={"tenure_months": 36},
            version=1,
        )
        db.add(v3)
        db.commit()
    finally:
        db.close()

    # Create a brand-new MatchCase via real POST /api/matches/run (starts in DRAFT)
    run_resp = client.post(
        "/api/matches/run",
        json={"venture_id": "ven-pub-3", "mandate_id": "man-inv-a"},
        headers=inv_a,
    )
    assert run_resp.status_code == 200
    draft_mc_id = run_resp.json()["id"]
    assert run_resp.json()["review_stage"] == ReviewStage.DRAFT.value

    # Direct DRAFT -> APPROVED_FOR_FACILITATION returns 409 with zero mutation
    bad_approve = client.patch(
        f"/api/matches/{draft_mc_id}/review",
        params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
        headers=rev_1,
    )
    assert bad_approve.status_code == 409

    db = SessionLocal()
    try:
        assert (
            db.query(MatchCase).filter(MatchCase.id == draft_mc_id).first().review_stage
            == ReviewStage.DRAFT
        )
        # Unrelated rows unchanged
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.APPROVED_FOR_FACILITATION
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first().review_stage
            == ReviewStage.AWAITING_REVIEW
        )
    finally:
        db.close()


def test_requested_case_closed_by_reviewer_declines_appointment_and_blocks_confirm_409(isolated_env):
    """Round 4: REQUESTED case -> reviewer sets CLOSED -> appointment DECLINED -> confirm attempt 409, stays CLOSED."""
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Create open appointment on approved mc-approved-a1 -> mc.review_stage becomes APPOINTMENT_REQUESTED
    appt_resp = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Closing Review Consistency",
            "preferred_times": ["Tue 14:00 IST"],
        },
        headers=inv_a,
    )
    assert appt_resp.status_code == 200
    appt_id = appt_resp.json()["id"]

    # Reviewer moves APPOINTMENT_REQUESTED case -> CLOSED
    close_resp = client.patch(
        "/api/matches/mc-approved-a1/review",
        params={"stage": ReviewStage.CLOSED.value},
        headers=rev_1,
    )
    assert close_resp.status_code == 200
    assert close_resp.json()["review_stage"] == ReviewStage.CLOSED.value

    # Appointment must now be DECLINED with system note, in same transaction
    db = SessionLocal()
    try:
        appt = db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_id).first()
        assert appt.status == AppointmentStatus.DECLINED
        assert "Invalidated: review stage changed" in (appt.notes or "")
    finally:
        db.close()

    # Confirming the invalidated/declined appointment returns 409 and case stays CLOSED
    confirm_bad = client.patch(
        f"/api/appointments/{appt_id}/status",
        params={"status": AppointmentStatus.CONFIRMED_SIMULATED.value},
        headers=rev_1,
    )
    assert confirm_bad.status_code == 409

    # Also verify an open REQUESTED appointment cannot be confirmed if linked mc.review_stage != APPOINTMENT_REQUESTED (409)
    db = SessionLocal()
    try:
        orphan_appt = AppointmentRequest(
            id="appt-desync-guard-01",
            match_case_id="mc-awaiting-b2",
            venture_id="ven-pub-2",
            investor_id="usr-inv-b",
            founder_id="usr-fnd-2",
            requested_by=UserRole.INVESTOR,
            meeting_purpose="Desync Check",
            sharing_scope="Brief",
            preferred_times=["Wed 11:00 IST"],
            status=AppointmentStatus.REQUESTED,
        )
        db.add(orphan_appt)
        db.commit()
    finally:
        db.close()

    assert (
        client.patch(
            "/api/appointments/appt-desync-guard-01/status",
            params={"status": AppointmentStatus.CONFIRMED_SIMULATED.value},
            headers=rev_1,
        ).status_code
        == 409
    )

    db = SessionLocal()
    try:
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.CLOSED
        )
        assert (
            db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_id).first().status
            == AppointmentStatus.DECLINED
        )
        assert (
            db.query(AppointmentRequest)
            .filter(AppointmentRequest.id == "appt-desync-guard-01")
            .first()
            .status
            == AppointmentStatus.REQUESTED
        )
        # Unrelated MatchCase unaffected
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first().review_stage
            == ReviewStage.AWAITING_REVIEW
        )
    finally:
        db.close()


def test_scheduled_case_on_recompute_and_reviewer_reset_preserves_confirmed_with_note(isolated_env):
    """Round 4: SCHEDULED case + PATCH /mandates/me -> case AWAITING_REVIEW, CONFIRMED_SIMULATED kept + note appended."""
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # Approve unrelated Investor B case and keep as control
    assert (
        client.patch(
            "/api/matches/mc-awaiting-b2/review",
            params={"stage": ReviewStage.APPROVED_FOR_FACILITATION.value},
            headers=rev_1,
        ).status_code
        == 200
    )

    # 1. Request & confirm Investor A appointment -> mc-approved-a1 becomes APPOINTMENT_SCHEDULED
    appt_resp = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-1",
            "match_case_id": "mc-approved-a1",
            "meeting_purpose": "Scheduled Diligence Review",
            "preferred_times": ["Fri 15:00 IST"],
        },
        headers=inv_a,
    )
    assert appt_resp.status_code == 200
    appt_id = appt_resp.json()["id"]

    assert (
        client.patch(
            f"/api/appointments/{appt_id}/status",
            params={"status": AppointmentStatus.CONFIRMED_SIMULATED.value},
            headers=rev_1,
        ).status_code
        == 200
    )

    # 2. Investor A updates mandate via real PATCH /api/mandates/me -> resets SCHEDULED to AWAITING_REVIEW,
    # leaves appointment CONFIRMED_SIMULATED and appends warning note.
    patch_a = client.patch(
        "/api/mandates/me",
        json={"firm_name": "Alpha Capital Post-Schedule", "ticket_max": 4200000.0},
        headers=inv_a,
    )
    assert patch_a.status_code == 200

    note_text = "Match data changed after confirmation; re-review required"
    db = SessionLocal()
    try:
        mc_a1 = db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first()
        appt_a = db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_id).first()
        assert mc_a1.review_stage == ReviewStage.AWAITING_REVIEW
        assert appt_a.status == AppointmentStatus.CONFIRMED_SIMULATED
        assert note_text in (appt_a.notes or "")
        # Unrelated Investor B case unchanged
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-awaiting-b2").first().review_stage
            == ReviewStage.APPROVED_FOR_FACILITATION
        )
    finally:
        db.close()

    # 3. Also test reviewer moving a SCHEDULED case (Investor B) to AWAITING_REVIEW appends the same note
    appt_b_resp = client.post(
        "/api/appointments",
        json={
            "venture_id": "ven-pub-2",
            "match_case_id": "mc-awaiting-b2",
            "meeting_purpose": "Investor B Scheduled Call",
            "preferred_times": ["Sat 11:00 IST"],
        },
        headers=inv_b,
    )
    assert appt_b_resp.status_code == 200
    appt_b_id = appt_b_resp.json()["id"]

    assert (
        client.patch(
            f"/api/appointments/{appt_b_id}/status",
            params={"status": AppointmentStatus.CONFIRMED_SIMULATED.value},
            headers=rev_1,
        ).status_code
        == 200
    )

    reset_b = client.patch(
        "/api/matches/mc-awaiting-b2/review",
        params={"stage": ReviewStage.AWAITING_REVIEW.value},
        headers=rev_1,
    )
    assert reset_b.status_code == 200
    assert reset_b.json()["review_stage"] == ReviewStage.AWAITING_REVIEW.value

    db = SessionLocal()
    try:
        appt_b = db.query(AppointmentRequest).filter(AppointmentRequest.id == appt_b_id).first()
        assert appt_b.status == AppointmentStatus.CONFIRMED_SIMULATED
        assert note_text in (appt_b.notes or "")
        # Unrelated Investor A closed case remains untouched
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-closed-a1").first().review_stage
            == ReviewStage.CLOSED
        )
    finally:
        db.close()


# --- Round 5: Exclude DRAFT Ventures from Matching & Investor Visibility ---


def test_draft_venture_excluded_from_recompute_and_investor_match_visibility(isolated_env):
    """Round 5: PATCH /mandates/me creates no case for DRAFT ventures; existing DRAFT facilitation cases reset;
    investor cannot list or read DRAFT venture cases (404), while founder owner & reviewer still can."""
    client, SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    fnd_2 = _headers("usr-fnd-2", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    # 1. PATCH /api/mandates/me for Investor A creates no MatchCase for ven-draft-1
    patch_a = client.patch(
        "/api/mandates/me",
        json={"firm_name": "Alpha Capital Draft Check", "ticket_max": 4500000.0},
        headers=inv_a,
    )
    assert patch_a.status_code == 200

    db = SessionLocal()
    try:
        assert (
            db.query(MatchCase)
            .filter(MatchCase.venture_id == "ven-draft-1", MatchCase.mandate_id == "man-inv-a")
            .count()
            == 0
        )

        # Seed an existing APPROVED_FOR_FACILITATION case + open REQUESTED appointment for a venture now DRAFT
        existing_draft_mc = MatchCase(
            id="mc-draft-existing-b1",
            venture_id="ven-draft-1",
            mandate_id="man-inv-b",
            venture_version=1,
            mandate_version=1,
            outcome=MatchOutcome.POTENTIALLY_SUITABLE,
            review_stage=ReviewStage.APPROVED_FOR_FACILITATION,
        )
        existing_draft_appt = AppointmentRequest(
            id="appt-draft-existing-b1",
            match_case_id="mc-draft-existing-b1",
            venture_id="ven-draft-1",
            investor_id="usr-inv-b",
            founder_id="usr-fnd-2",
            requested_by=UserRole.INVESTOR,
            meeting_purpose="Pre-draft call",
            sharing_scope="Summary",
            preferred_times=["Mon 10:00 IST"],
            status=AppointmentStatus.REQUESTED,
        )
        db.add_all([existing_draft_mc, existing_draft_appt])
        db.commit()
    finally:
        db.close()

    # 2. PATCH /api/mandates/me for Investor B leaves existing DRAFT case un-recomputed (mandate_version=1),
    # but resets its FACILITATION stage -> AWAITING_REVIEW & declines open appointment via shared helper.
    patch_b = client.patch(
        "/api/mandates/me",
        json={"firm_name": "Beta Ventures Draft Check", "ticket_max": 9000000.0},
        headers=inv_b,
    )
    assert patch_b.status_code == 200
    assert patch_b.json()["version"] == 2

    db = SessionLocal()
    try:
        mc_draft = db.query(MatchCase).filter(MatchCase.id == "mc-draft-existing-b1").first()
        appt_draft = (
            db.query(AppointmentRequest).filter(AppointmentRequest.id == "appt-draft-existing-b1").first()
        )
        assert mc_draft is not None
        assert mc_draft.mandate_version == 1  # Not recomputed/updated
        assert mc_draft.review_stage == ReviewStage.AWAITING_REVIEW
        assert appt_draft.status == AppointmentStatus.DECLINED
        assert "Invalidated: match data changed" in (appt_draft.notes or "")
        # Unrelated Investor A MatchCase & Venture remain unchanged
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-approved-a1").first().review_stage
            == ReviewStage.AWAITING_REVIEW
        )
        assert (
            db.query(MatchCase).filter(MatchCase.id == "mc-closed-a1").first().review_stage
            == ReviewStage.CLOSED
        )
        assert db.query(Venture).filter(Venture.id == "ven-pub-1").first().version == 1
    finally:
        db.close()

    # 3. Investor B cannot list or read mc-draft-existing-b1 (404) or see ven-draft-1 in recommended
    inv_b_list_ids = {c["id"] for c in client.get("/api/matches", headers=inv_b).json()}
    assert "mc-draft-existing-b1" not in inv_b_list_ids
    assert client.get("/api/matches/mc-draft-existing-b1", headers=inv_b).status_code == 404
    rec_ids = {
        r["venture_id"]
        for r in client.get("/api/matches/recommended", params={"limit": 20}, headers=inv_b).json()
    }
    assert "ven-draft-1" not in rec_ids

    # 4. Owning founder (usr-fnd-2) and reviewer STILL list and read mc-draft-existing-b1 (200)
    fnd_2_list_ids = {c["id"] for c in client.get("/api/matches", headers=fnd_2).json()}
    rev_list_ids = {c["id"] for c in client.get("/api/matches", headers=rev_1).json()}
    assert "mc-draft-existing-b1" in fnd_2_list_ids
    assert "mc-draft-existing-b1" in rev_list_ids
    assert client.get("/api/matches/mc-draft-existing-b1", headers=fnd_2).status_code == 200
    assert client.get("/api/matches/mc-draft-existing-b1", headers=rev_1).status_code == 200


def test_investor_onboarding_analyze_auth_size_and_rate_limit(isolated_env):
    """POST /api/mandates/onboarding/analyze enforces INVESTOR auth, 64KB cap, and 10/60s rate limit."""
    from app.api.onboarding import reset_analyze_rate_limits

    client, _SessionLocal = isolated_env
    inv_a = _headers("usr-inv-a", UserRole.INVESTOR)
    inv_b = _headers("usr-inv-b", UserRole.INVESTOR)
    fnd_1 = _headers("usr-fnd-1", UserRole.FOUNDER)
    rev_1 = _headers("usr-rev-1", UserRole.REVIEWER)

    valid_payload = {"answers": {"investor_type": "Angel investor"}}
    reset_analyze_rate_limits()
    try:
        # 1. Unauthenticated -> 401
        assert client.post("/api/mandates/onboarding/analyze", json=valid_payload).status_code == 401
        # 2. Founder & Reviewer -> 403
        assert client.post("/api/mandates/onboarding/analyze", json=valid_payload, headers=fnd_1).status_code == 403
        assert client.post("/api/mandates/onboarding/analyze", json=valid_payload, headers=rev_1).status_code == 403
        # 3. Oversized payload (> 64KB) -> 413
        oversized = {"answers": {}, "natural_language_note": "x" * 70000}
        assert client.post("/api/mandates/onboarding/analyze", json=oversized, headers=inv_a).status_code == 413

        # 4. Reset limiter and verify 10 investor calls return 200, 11th returns 429
        reset_analyze_rate_limits()
        for _ in range(10):
            r_ok = client.post("/api/mandates/onboarding/analyze", json=valid_payload, headers=inv_a)
            assert r_ok.status_code == 200

        r_blocked = client.post("/api/mandates/onboarding/analyze", json=valid_payload, headers=inv_a)
        assert r_blocked.status_code == 429
        assert "Retry-After" in r_blocked.headers

        # 5. Another investor still has their own bucket -> 200
        assert client.post("/api/mandates/onboarding/analyze", json=valid_payload, headers=inv_b).status_code == 200
    finally:
        reset_analyze_rate_limits()


# --- Investor questionnaire: a skipped question is never answered for the investor ---


def _new_investor(client, email):
    reg = client.post(
        "/api/auth/register",
        json={"email": email, "password": "demo-test-123", "full_name": "Asha Pillai", "role": "INVESTOR"},
    )
    assert reg.status_code in (200, 201), reg.text
    return {"Authorization": f"Bearer {reg.json()['access_token']}"}


def test_analysis_proposes_only_what_was_stated():
    from app.services.ai_service import AIAssistantService

    empty = AIAssistantService.analyze_investor_onboarding({})
    assert empty["proposed_mandate"] == {}
    assert empty["investor_summary"] == "No preferences stated yet."

    one = AIAssistantService.analyze_investor_onboarding(
        {"target_sectors": ["Healthcare"], "accepted_arrangements": ["Not sure"], "ticket_min": "", "ticket_max": None}
    )
    assert set(one["proposed_mandate"]) == {"target_sectors", "thesis_summary"}
    assert one["investor_summary"] == "Industries: Healthcare."

    noted = AIAssistantService.analyze_investor_onboarding({}, "I can invest up to 50 lakh")
    assert noted["proposed_mandate"]["ticket_max"] == 5000000.0
    assert "ticket_min" not in noted["proposed_mandate"]


def test_questionnaire_records_skipped_questions_as_not_stated(isolated_env):
    client, _ = isolated_env
    headers = _new_investor(client, "asha.skips@example.com")
    res = client.post(
        "/api/mandates/onboarding/submit",
        json={"answers": {"target_sectors": ["Healthcare"]}, "confirmed_mandate": {}},
        headers=headers,
    )
    assert res.status_code == 200, res.text
    mandate = res.json()["mandate"]
    assert mandate["target_sectors"] == ["Healthcare"]
    assert mandate["firm_name"] == "Asha Pillai"
    assert mandate["ticket_min"] is None and mandate["ticket_max"] is None
    for field in ("target_stages", "locations", "accepted_arrangements", "acceptable_structures", "mandatory_sectors"):
        assert mandate[field] == [], field
    for field in ("time_horizon", "desired_involvement", "willing_to_follow_up"):
        assert mandate[field] == "NOT_SPECIFIED", field
    profile = res.json()["investor_profile"]
    assert profile["risk_tolerance_level"] is None and profile["expected_evidence"] == []


def test_questionnaire_keeps_earlier_preferences_and_can_clear_them(isolated_env):
    client, _ = isolated_env
    headers = _new_investor(client, "asha.keeps@example.com")
    saved = client.patch(
        "/api/mandates/me",
        json={"firm_name": "Asha Pillai", "locations": ["Kochi"], "ticket_min": 500000, "ticket_max": 900000},
        headers=headers,
    )
    assert saved.status_code == 200, saved.text

    res = client.post(
        "/api/mandates/onboarding/submit",
        json={"answers": {"time_horizon": "1_TO_3_YEARS"}},
        headers=headers,
    ).json()["mandate"]
    assert res["time_horizon"] == "1_TO_3_YEARS"
    assert res["locations"] == ["Kochi"]
    assert (res["ticket_min"], res["ticket_max"]) == (500000, 900000)

    cleared = client.post(
        "/api/mandates/onboarding/submit",
        json={"answers": {}, "confirmed_mandate": {"locations": [], "ticket_min": None, "ticket_max": None}},
        headers=headers,
    ).json()["mandate"]
    assert cleared["locations"] == []
    assert cleared["ticket_min"] is None and cleared["ticket_max"] is None


def test_questionnaire_keeps_a_follow_up_choice_made_elsewhere(isolated_env):
    client, _ = isolated_env
    headers = _new_investor(client, "asha.follow@example.com")
    chosen = {"desired_involvement": "ACTIVE_ADVISORY", "willing_to_follow_up": "PERIODIC_CHECK_IN"}
    client.patch("/api/mandates/me", json={"firm_name": "Asha Pillai", **chosen}, headers=headers)

    def submit(involvement):
        body = {"answers": {"desired_involvement": involvement}}
        return client.post("/api/mandates/onboarding/submit", json=body, headers=headers).json()["mandate"]

    assert submit("ACTIVE_ADVISORY")["willing_to_follow_up"] == "PERIODIC_CHECK_IN"
    assert submit("ACTIVE_HANDS_ON")["willing_to_follow_up"] == "MONTHLY_OPERATIONAL_REVIEWS"


@pytest.mark.parametrize("low,high", [(5000000, 1000000), (-5, 100), ("abc", 100), (0, 100)])
def test_questionnaire_rejects_impossible_amounts(isolated_env, low, high):
    client, _ = isolated_env
    headers = _new_investor(client, "asha.amounts@example.com")
    res = client.post(
        "/api/mandates/onboarding/submit",
        json={"answers": {}, "confirmed_mandate": {"ticket_min": low, "ticket_max": high}},
        headers=headers,
    )
    assert res.status_code == 422
    assert client.get("/api/mandates/me", headers=headers).status_code == 404
