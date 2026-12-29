"""Unit & API tests verifying removal of invented ticket defaults in matching_service.py."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import auth as auth_module
from app.main import app
from app.models.database import Base, get_db
from app.models.models import (
    InvestorMandate,
    MatchOutcome,
    User,
    UserRole,
    Venture,
    VerificationStatus,
)
from app.services.matching_service import (
    _parse_finite_positive_number,
    evaluate_match,
    has_valid_mandate_tickets,
    has_valid_venture_tickets,
    recompute_matches_for_mandate,
    recompute_matches_for_venture,
)


def _auth_header(user_id: str, role: UserRole) -> dict[str, str]:
    token = auth_module.create_local_token(user_id, role.value)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def ticket_env(monkeypatch):
    monkeypatch.setattr(auth_module, "supabase_client", None)
    monkeypatch.setattr(auth_module, "supabase_admin", None)

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    try:
        pwd = auth_module.hash_password("password123")
        fnd = User(
            id="tkt-fnd-1",
            email="tkt.fnd@test.local",
            password_hash=pwd,
            full_name="Ticket Founder",
            role=UserRole.FOUNDER,
        )
        inv_valid = User(
            id="tkt-inv-valid",
            email="tkt.valid@test.local",
            password_hash=pwd,
            full_name="Valid Investor",
            role=UserRole.INVESTOR,
        )
        inv_missing = User(
            id="tkt-inv-missing",
            email="tkt.missing@test.local",
            password_hash=pwd,
            full_name="Incomplete Investor",
            role=UserRole.INVESTOR,
        )
        db.add_all([fnd, inv_valid, inv_missing])

        v_valid = Venture(
            id="tkt-ven-valid",
            founder_id="tkt-fnd-1",
            company_name="Valid Ticket Manufacturing",
            sector="Manufacturing",
            location="Pune",
            stage="Established",
            capital_target=4000000.0,
            ticket_min=500000.0,
            ticket_max=2000000.0,
            capital_structures=["LOAN"],
            proposed_arrangement="LOAN",
            verification_status=VerificationStatus.PARTIALLY_VERIFIED,
            version=1,
        )
        v_missing_tickets = Venture(
            id="tkt-ven-missing",
            founder_id="tkt-fnd-1",
            company_name="Missing Ticket Foods",
            sector="Manufacturing",
            location="Pune",
            stage="Established",
            capital_target=4000000.0,
            ticket_min=None,
            ticket_max=None,
            capital_structures=["LOAN"],
            proposed_arrangement="LOAN",
            verification_status=VerificationStatus.PARTIALLY_VERIFIED,
            version=1,
        )
        v_invalid_bounds = Venture(
            id="tkt-ven-invalid",
            founder_id="tkt-fnd-1",
            company_name="Invalid Ticket Bounds Co",
            sector="Manufacturing",
            location="Pune",
            stage="Established",
            capital_target=2000000.0,
            ticket_min=500000.0,
            ticket_max=3000000.0,  # exceeds capital_target
            capital_structures=["LOAN"],
            proposed_arrangement="LOAN",
            verification_status=VerificationStatus.PARTIALLY_VERIFIED,
            version=1,
        )
        db.add_all([v_valid, v_missing_tickets, v_invalid_bounds])

        m_valid = InvestorMandate(
            id="tkt-man-valid",
            investor_id="tkt-inv-valid",
            firm_name="Valid Ticket Capital",
            target_sectors=["Manufacturing"],
            target_stages=["Established"],
            locations=["Pune", "India"],
            ticket_min=1000000.0,
            ticket_max=3000000.0,
            acceptable_structures=["LOAN"],
            accepted_arrangements=["LOAN"],
            version=1,
        )
        m_missing = InvestorMandate(
            id="tkt-man-missing",
            investor_id="tkt-inv-missing",
            firm_name="Missing Ticket Capital",
            target_sectors=["Manufacturing"],
            target_stages=["Established"],
            locations=["Pune", "India"],
            ticket_min=None,
            ticket_max=None,
            acceptable_structures=["LOAN"],
            accepted_arrangements=["LOAN"],
            version=1,
        )
        db.add_all([m_valid, m_missing])
        db.commit()
    finally:
        db.close()

    def override_get_db():
        s = TestingSessionLocal()
        try:
            yield s
        finally:
            s.close()

    prev = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override_get_db
    try:
        yield TestClient(app), TestingSessionLocal
    finally:
        if prev is None:
            app.dependency_overrides.pop(get_db, None)
        else:
            app.dependency_overrides[get_db] = prev
        Base.metadata.drop_all(bind=engine)


def test_missing_and_invalid_venture_tickets_need_more_info_and_excluded_from_recommended(ticket_env):
    client, SessionLocal = ticket_env
    db = SessionLocal()
    try:
        m_valid = db.query(InvestorMandate).filter(InvestorMandate.id == "tkt-man-valid").first()
        v_missing = db.query(Venture).filter(Venture.id == "tkt-ven-missing").first()
        v_invalid = db.query(Venture).filter(Venture.id == "tkt-ven-invalid").first()

        assert has_valid_venture_tickets(v_missing) is False
        assert has_valid_venture_tickets(v_invalid) is False

        for target_v in (v_missing, v_invalid):
            res = evaluate_match(target_v, m_valid)
            ticket_rule = next(rr for rr in res["rule_results"] if rr["rule"] == "ticket_range")
            assert ticket_rule["result"] == "UNKNOWN"
            assert "needs more information" in ticket_rule["reason"].lower()
            assert res["outcome"] == MatchOutcome.NEEDS_MORE_INFORMATION
            assert any("ticket" in msg.lower() for msg in res["missing_information"])
    finally:
        db.close()

    rec_resp = client.get("/api/matches/recommended", headers=_auth_header("tkt-inv-valid", UserRole.INVESTOR))
    assert rec_resp.status_code == 200
    rec_ids = [r["venture_id"] for r in rec_resp.json()]
    assert rec_ids == ["tkt-ven-valid"]


def test_missing_mandate_tickets_need_more_info_and_return_empty_recommended(ticket_env):
    client, SessionLocal = ticket_env
    db = SessionLocal()
    try:
        v_valid = db.query(Venture).filter(Venture.id == "tkt-ven-valid").first()
        m_missing = db.query(InvestorMandate).filter(InvestorMandate.id == "tkt-man-missing").first()

        assert has_valid_venture_tickets(v_valid) is True
        assert has_valid_mandate_tickets(m_missing) is False

        res = evaluate_match(v_valid, m_missing)
        ticket_rule = next(rr for rr in res["rule_results"] if rr["rule"] == "ticket_range")
        assert ticket_rule["result"] == "UNKNOWN"
        assert "needs more information" in ticket_rule["reason"].lower()
        assert res["outcome"] == MatchOutcome.NEEDS_MORE_INFORMATION
        assert any("mandate ticket" in msg.lower() for msg in res["missing_information"])
    finally:
        db.close()

    rec_resp = client.get("/api/matches/recommended", headers=_auth_header("tkt-inv-missing", UserRole.INVESTOR))
    assert rec_resp.status_code == 200
    assert rec_resp.json() == []


def test_valid_tickets_match_overlap_or_mismatch_unchanged(ticket_env):
    client, SessionLocal = ticket_env
    db = SessionLocal()
    try:
        v_valid = db.query(Venture).filter(Venture.id == "tkt-ven-valid").first()
        m_valid = db.query(InvestorMandate).filter(InvestorMandate.id == "tkt-man-valid").first()

        ok_res = evaluate_match(v_valid, m_valid)
        ok_rule = next(rr for rr in ok_res["rule_results"] if rr["rule"] == "ticket_range")
        assert ok_rule["result"] == "PASS"
        assert ok_res["outcome"] == MatchOutcome.POTENTIALLY_SUITABLE

        # Shift mandate min above venture max -> FAIL / UNSUITABLE
        m_valid.ticket_min = 2500000.0
        m_valid.ticket_max = 5000000.0
        fail_res = evaluate_match(v_valid, m_valid)
        fail_rule = next(rr for rr in fail_res["rule_results"] if rr["rule"] == "ticket_range")
        assert fail_rule["result"] == "FAIL"
        assert fail_res["outcome"] == MatchOutcome.UNSUITABLE
    finally:
        db.close()


def test_non_finite_bool_and_sub_10l_tickets_and_recomputation(ticket_env):
    _, SessionLocal = ticket_env
    db = SessionLocal()
    try:
        v_valid = db.query(Venture).filter(Venture.id == "tkt-ven-valid").first()
        m_valid = db.query(InvestorMandate).filter(InvestorMandate.id == "tkt-man-valid").first()

        # NaN / Inf / -Inf / Overflow / bool inputs rejected cleanly on both venture and mandate
        assert _parse_finite_positive_number(10**400) is None
        assert _parse_finite_positive_number(-(10**400)) is None

        for bad_val in (float("nan"), float("inf"), float("-inf"), 10**400, True, False, -50000.0, 0.0):
            v_probe = Venture(
                id="tkt-probe-v",
                founder_id="tkt-fnd-1",
                company_name="Probe Co",
                sector="Manufacturing",
                location="Pune",
                stage="Established",
                capital_target=4000000.0,
                ticket_min=bad_val,
                ticket_max=1000000.0,
                capital_structures=["LOAN"],
                proposed_arrangement="LOAN",
                verification_status=VerificationStatus.UNDER_REVIEW,
                version=1,
            )
            assert has_valid_venture_tickets(v_probe) is False

            m_probe = InvestorMandate(
                id="tkt-probe-m",
                investor_id="tkt-inv-valid",
                firm_name="Probe Cap",
                target_sectors=["Manufacturing"],
                target_stages=["Established"],
                locations=["Pune"],
                ticket_min=100000.0,
                ticket_max=bad_val,
                acceptable_structures=["LOAN"],
                accepted_arrangements=["LOAN"],
                version=1,
            )
            assert has_valid_mandate_tickets(m_probe) is False

        # Valid individual tickets below ₹10 lakh (e.g. ₹1L - ₹5L) remain supported
        v_valid.ticket_min = 100000.0
        v_valid.ticket_max = 500000.0
        v_valid.version += 1
        m_valid.ticket_min = 250000.0
        m_valid.ticket_max = 800000.0
        m_valid.version += 1
        db.commit()

        recompute_matches_for_venture(db, v_valid)
        db.commit()
        from app.models.models import MatchCase

        mc = (
            db.query(MatchCase)
            .filter(MatchCase.venture_id == v_valid.id, MatchCase.mandate_id == m_valid.id)
            .first()
        )
        assert mc is not None
        assert mc.outcome == MatchOutcome.POTENTIALLY_SUITABLE

        # Clearing venture tickets triggers recomputation back to NEEDS_MORE_INFORMATION
        v_valid.ticket_min = None
        v_valid.version += 1
        db.commit()
        recompute_matches_for_mandate(db, m_valid)
        db.commit()
        db.refresh(mc)
        assert mc.outcome == MatchOutcome.NEEDS_MORE_INFORMATION
    finally:
        db.close()
