import base64
import json
import time
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models.database import Base, get_db
from app.models.models import User, UserRole
from app.main import (
    app,
    get_allowed_cors_origins,
    is_dev_reset_allowed,
    should_auto_seed_demo,
)
from app.api.auth import (
    create_local_token,
    hash_password,
    get_jwt_secret,
)

# Isolated in-memory SQLite database (zero writes to app SQLite/Postgres DB)
TEST_DATABASE_URL = "sqlite:///:memory:"
test_engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture
def isolated_client():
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
                id="usr-founder-sec-test",
                email="founder.sec@nivesha.in",
                password_hash=pw,
                full_name="Security Founder",
                role=UserRole.FOUNDER,
                firm_or_company="Test Venture Co",
            ),
            User(
                id="usr-reviewer-sec-test",
                email="reviewer.sec@nivesha.in",
                password_hash=pw,
                full_name="Security Reviewer",
                role=UserRole.REVIEWER,
                firm_or_company="Nivesha Ventures",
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


def test_forged_and_expired_tokens_rejected(isolated_client):
    """Forged base64 tokens, tampered signatures, and expired tokens must return 401."""
    forged_payload = base64.b64encode(
        json.dumps({"sub": "usr-reviewer-sec-test", "role": "REVIEWER", "exp": int(time.time()) + 3600}).encode()
    ).decode()
    forged_token = f"{forged_payload}.forgedsignature00"

    r_forged = isolated_client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged_token}"})
    assert r_forged.status_code == 401

    expired_payload = base64.b64encode(
        json.dumps({"sub": "usr-founder-sec-test", "role": "FOUNDER", "exp": int(time.time()) - 60}).encode()
    ).decode()
    r_expired = isolated_client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired_payload}.bad"})
    assert r_expired.status_code == 401


def test_valid_hmac_token_and_exact_password_verification(isolated_client):
    """Exact password succeeds with HMAC token; Password123! variant backdoor must fail with 401."""
    bad_variant = isolated_client.post(
        "/api/auth/login",
        json={"email": "founder.sec@nivesha.in", "password": "Password123!"},
    )
    assert bad_variant.status_code == 401

    good_login = isolated_client.post(
        "/api/auth/login",
        json={"email": "founder.sec@nivesha.in", "password": "password123"},
    )
    assert good_login.status_code == 200
    token = good_login.json()["access_token"]

    me_resp = isolated_client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["id"] == "usr-founder-sec-test"
    assert me_resp.json()["role"] == "FOUNDER"


def test_role_mismatch_in_token_rejected(isolated_client):
    """Token whose signed role does not match authoritative DB user role must fail with 401."""
    tampered_role_token = create_local_token("usr-founder-sec-test", "REVIEWER")
    resp = isolated_client.get("/api/auth/me", headers={"Authorization": f"Bearer {tampered_role_token}"})
    assert resp.status_code == 401


def test_reviewer_self_registration_forbidden(isolated_client):
    """Self-registering as REVIEWER must be rejected with 403; FOUNDER registration succeeds."""
    r_rev = isolated_client.post(
        "/api/auth/register",
        json={
            "email": "attacker@nivesha.in",
            "password": "StrongPassword123",
            "full_name": "Unauthorized Reviewer",
            "role": "REVIEWER",
        },
    )
    assert r_rev.status_code == 403

    r_founder = isolated_client.post(
        "/api/auth/register",
        json={
            "email": "new.founder@nivesha.in",
            "password": "StrongPassword123",
            "full_name": "Valid Founder",
            "role": "FOUNDER",
            "firm_or_company": "Valid Co",
        },
    )
    assert r_founder.status_code == 200
    assert r_founder.json()["user"]["role"] == "FOUNDER"


def test_production_env_guards_and_dev_reset_protection(isolated_client, monkeypatch):
    """Verify JWT_SECRET requirement, strict CORS, demo seeding guard, and /api/dev/reset RBAC."""
    # Unauthenticated /api/dev/reset -> 401
    assert isolated_client.post("/api/dev/reset").status_code == 401

    # Non-reviewer /api/dev/reset -> 403
    founder_tok = create_local_token("usr-founder-sec-test", "FOUNDER")
    r_founder_reset = isolated_client.post(
        "/api/dev/reset",
        headers={"Authorization": f"Bearer {founder_tok}"},
    )
    assert r_founder_reset.status_code == 403

    # Production environment checks
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.delenv("CORS_ORIGINS", raising=False)

    assert should_auto_seed_demo() is False
    assert is_dev_reset_allowed() is False
    assert get_allowed_cors_origins() == []

    # Reviewer cannot reset in production -> 403
    monkeypatch.setenv("JWT_SECRET", "a-very-strong-production-secret-key-at-least-32-chars")
    rev_tok = create_local_token("usr-reviewer-sec-test", "REVIEWER")
    r_prod_reset = isolated_client.post(
        "/api/dev/reset",
        headers={"Authorization": f"Bearer {rev_tok}"},
    )
    assert r_prod_reset.status_code == 403

    # Missing or weak JWT_SECRET in production fails closed
    monkeypatch.delenv("JWT_SECRET", raising=False)
    with pytest.raises(HTTPException):
        get_jwt_secret()

    monkeypatch.setenv("CORS_ORIGINS", "https://app.nivesha.in, *")
    assert get_allowed_cors_origins() == ["https://app.nivesha.in"]
