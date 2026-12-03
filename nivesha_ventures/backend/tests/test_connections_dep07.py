import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

os.environ.setdefault("ENVIRONMENT", "development")

from app.api.auth import create_local_token, hash_password
from app.main import app
from app.models.database import Base, get_db
from app.models.models import (
    Connection,
    ConnectionStatus,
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
def dep07_client():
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
        founder = User(
            id="usr-dep07-founder",
            email="founder.dep07@nivesha.in",
            password_hash=pw,
            full_name="DEP07 Founder",
            role=UserRole.FOUNDER,
            firm_or_company="DEP07 Works",
        )
        investor = User(
            id="usr-dep07-investor",
            email="investor.dep07@nivesha.in",
            password_hash=pw,
            full_name="DEP07 Investor",
            role=UserRole.INVESTOR,
            firm_or_company="DEP07 Capital",
        )
        reviewer = User(
            id="usr-dep07-reviewer",
            email="reviewer.dep07@nivesha.in",
            password_hash=pw,
            full_name="DEP07 Reviewer",
            role=UserRole.REVIEWER,
            firm_or_company="Nivesha Ventures",
        )
        venture = Venture(
            id="ven-dep07-01",
            founder_id=founder.id,
            company_name="DEP07 Precision",
            tag_line="Industrial tooling expansion",
            business_context="Operating manufacturing facility.",
            sector="Manufacturing / Industrial",
            location="Pune",
            stage="ESTABLISHED_OPERATING",
            capital_target=2500000.0,
            ticket_min=500000.0,
            ticket_max=2500000.0,
            currency="INR",
            capital_structures=["DEBT"],
            verification_status=VerificationStatus.VERIFIED,
            operating_track_record={
                "annual_financials": [
                    {
                        "period": "FY24-25",
                        "period_type": "FULL_FY",
                        "period_end": "2025-03-31",
                        "revenue_inr": {"status": "PROVIDED", "value": 10000000, "confidentiality": "AUTHORIZED_INVESTOR"},
                        "ebitda_inr": {"status": "PROVIDED", "value": 2500000, "confidentiality": "AUTHORIZED_INVESTOR"},
                        "net_profit_inr": {"status": "PROVIDED", "value": 1400000, "confidentiality": "POST_CONSENT"},
                    }
                ]
            },
        )
        db.add_all([founder, investor, reviewer, venture])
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
    token = create_local_token(user_id, role)
    return {"Authorization": f"Bearer {token}"}


def test_connection_model_default_reviewer_approved_false(dep07_client):
    """ORM default for Connection.reviewer_approved must strictly be False."""
    db = TestingSessionLocal()
    try:
        conn = Connection(
            id="conn-orm-default-check",
            venture_id="ven-dep07-01",
            investor_id="usr-dep07-investor",
        )
        db.add(conn)
        db.commit()
        db.refresh(conn)
        assert conn.reviewer_approved is False
        assert conn.investor_consent is False
        assert conn.founder_consent is False
        assert conn.status == ConnectionStatus.REQUESTED
    finally:
        db.close()


def test_new_connection_locked_until_reviewer_approves_then_unlocks(dep07_client):
    """New connection starts reviewer_approved=False and stays locked until reviewer approval."""
    inv_hdr = _auth_header("usr-dep07-investor", "INVESTOR")
    fnd_hdr = _auth_header("usr-dep07-founder", "FOUNDER")
    rev_hdr = _auth_header("usr-dep07-reviewer", "REVIEWER")

    # 1. Investor initiates connection -> reviewer_approved is False, status REQUESTED
    req = dep07_client.post(
        "/api/connections/request",
        json={"venture_id": "ven-dep07-01", "note": "Requesting diligence intro."},
        headers=inv_hdr,
    )
    assert req.status_code == 200
    body = req.json()
    cid = body["id"]
    assert body["reviewer_approved"] is False
    assert body["investor_consent"] is True
    assert body["founder_consent"] is False
    assert body["status"] == "REQUESTED"

    # 2. Founder consents before reviewer approval -> stays REQUESTED and locked
    consent = dep07_client.post(
        f"/api/connections/{cid}/consent",
        json={"consent": True},
        headers=fnd_hdr,
    )
    assert consent.status_code == 200
    assert consent.json()["founder_consent"] is True
    assert consent.json()["reviewer_approved"] is False
    assert consent.json()["status"] == "REQUESTED"

    # Messaging and post-consent details remain denied before reviewer approval
    assert dep07_client.get(f"/api/connections/{cid}/messages", headers=inv_hdr).status_code == 403
    assert dep07_client.get(f"/api/connections/{cid}/messages", headers=fnd_hdr).status_code == 403
    assert (
        dep07_client.post(
            f"/api/connections/{cid}/messages",
            json={"content": "Should be denied pre-review"},
            headers=inv_hdr,
        ).status_code
        == 403
    )
    assert dep07_client.get("/api/connections/messages/unread", headers=fnd_hdr).json() == []

    pre_detail = dep07_client.get("/api/ventures/ven-dep07-01", headers=inv_hdr)
    assert pre_detail.status_code == 200
    assert pre_detail.json()["calculated_metrics"]["metrics"]["net_profit_margin_pct"]["status"] == "REDACTED_PRE_CONSENT"

    # 3. Reviewer approves -> reviewer_approved=True, CONNECTED, messaging & details unlocked
    rev = dep07_client.post(
        f"/api/connections/{cid}/review",
        json={"approved": True},
        headers=rev_hdr,
    )
    assert rev.status_code == 200
    assert rev.json()["reviewer_approved"] is True
    assert rev.json()["status"] == "CONNECTED"
    assert rev.json()["connected_at"] is not None

    send_msg = dep07_client.post(
        f"/api/connections/{cid}/messages",
        json={"content": "Reviewer approved — ready to discuss."},
        headers=inv_hdr,
    )
    assert send_msg.status_code == 201

    # Unread endpoint returns message BEFORE recipient reads /messages
    unread_fnd = dep07_client.get("/api/connections/messages/unread", headers=fnd_hdr)
    assert unread_fnd.status_code == 200
    assert len(unread_fnd.json()) >= 1

    assert dep07_client.get(f"/api/connections/{cid}/messages", headers=fnd_hdr).status_code == 200

    post_detail = dep07_client.get("/api/ventures/ven-dep07-01", headers=inv_hdr)
    assert post_detail.status_code == 200
    assert post_detail.json()["calculated_metrics"]["metrics"]["net_profit_margin_pct"]["status"] == "COMPUTED"


def test_non_reviewer_cannot_approve_or_mutate_connection(dep07_client):
    """Founders and investors get 403 on review and cannot mutate reviewer_approved in DB."""
    inv_hdr = _auth_header("usr-dep07-investor", "INVESTOR")
    fnd_hdr = _auth_header("usr-dep07-founder", "FOUNDER")

    req = dep07_client.post(
        "/api/connections/request",
        json={"venture_id": "ven-dep07-01", "note": "Check RBAC"},
        headers=inv_hdr,
    )
    assert req.status_code == 200
    cid = req.json()["id"]

    # Non-reviewer attempts rejected with 403
    r_inv = dep07_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=inv_hdr)
    r_fnd = dep07_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=fnd_hdr)
    assert r_inv.status_code == 403
    assert r_fnd.status_code == 403

    # Verify DB state remained completely unmutated
    db = TestingSessionLocal()
    try:
        conn = db.query(Connection).filter(Connection.id == cid).first()
        assert conn is not None
        assert conn.reviewer_approved is False
        assert conn.status == ConnectionStatus.REQUESTED
        assert conn.connected_at is None
    finally:
        db.close()


def test_reviewer_decline_blocks_connection_and_messaging(dep07_client):
    """Reviewer rejection leaves reviewer_approved=False and permanently declines connection."""
    inv_hdr = _auth_header("usr-dep07-investor", "INVESTOR")
    rev_hdr = _auth_header("usr-dep07-reviewer", "REVIEWER")

    cid = dep07_client.post(
        "/api/connections/request",
        json={"venture_id": "ven-dep07-01"},
        headers=inv_hdr,
    ).json()["id"]

    reject = dep07_client.post(f"/api/connections/{cid}/review", json={"approved": False}, headers=rev_hdr)
    assert reject.status_code == 200
    assert reject.json()["reviewer_approved"] is False
    assert reject.json()["status"] == "DECLINED"
    assert dep07_client.get(f"/api/connections/{cid}/messages", headers=inv_hdr).status_code == 403
    assert dep07_client.post(f"/api/connections/{cid}/review", json={"approved": True}, headers=rev_hdr).status_code == 409
