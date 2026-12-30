"""Session renewal: expires_at, the refresh cookie, /auth/refresh and /auth/logout."""

import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from supabase_auth.errors import AuthApiError, AuthRetryableError

import app.api.auth as auth
from app.main import app
from app.models.database import Base, get_db
from app.models.models import User, UserRole

LOGIN = {"email": "inv@example.in", "password": "password123"}
OTHER = {"email": "founder@example.in", "password": "password123"}


def sign_in(client, body=LOGIN):
    """Signs in and returns the header that names this sign-in."""
    return {"X-Session-Id": client.post("/api/auth/login", json=body).json()["session_id"]}


def refresh(client, session):
    return client.post("/api/auth/refresh", headers=session)


class FakeSupabase:
    """Behaves like Supabase Auth: every refresh token works once and is replaced by a new one."""

    def __init__(self):
        self.valid = {}
        self.count = 0
        self.error = None
        self.signed_out = []
        self.auth = SimpleNamespace(
            sign_in_with_password=self._sign_in,
            refresh_session=self._refresh,
            admin=SimpleNamespace(sign_out=lambda token, scope: self.signed_out.append((token, scope))),
        )

    def _issue(self, uid, email):
        self.count += 1
        self.valid[f"refresh-{self.count}"] = (uid, email)
        user = SimpleNamespace(id=uid, email=email)
        session = SimpleNamespace(
            access_token=f"access-{self.count}", refresh_token=f"refresh-{self.count}",
            expires_at=int(time.time()) + 3600, expires_in=3600, user=user,
        )
        return SimpleNamespace(session=session, user=user)

    def _sign_in(self, creds):
        if creds["password"] != LOGIN["password"]:
            raise AuthApiError("Invalid login credentials", 400, None)
        return self._issue("inv-1" if creds["email"] == LOGIN["email"] else "fou-1", creds["email"])

    def _refresh(self, token):
        if self.error:
            raise self.error
        if token not in self.valid:
            raise AuthApiError("Invalid Refresh Token", 400, None)
        return self._issue(*self.valid.pop(token))


@pytest.fixture()
def env(monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    Base.metadata.create_all(bind=engine)

    def override():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    previous = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = override
    db = Session()
    db.add(User(
        id="inv-1", email=LOGIN["email"], password_hash=auth.hash_password(LOGIN["password"]),
        full_name="Investor One", role=UserRole.INVESTOR,
    ))
    db.add(User(
        id="fou-1", email=OTHER["email"], password_hash=auth.hash_password(OTHER["password"]),
        full_name="Founder One", role=UserRole.FOUNDER,
    ))
    db.commit()
    db.close()
    fake = FakeSupabase()
    monkeypatch.setattr(auth, "_session_client", lambda: fake)
    try:
        yield TestClient(app), fake, Session
    finally:
        if previous is not None:
            app.dependency_overrides[get_db] = previous
        else:
            app.dependency_overrides.pop(get_db, None)


def test_login_returns_expiry_and_keeps_the_refresh_token_out_of_the_reply(env):
    client, _, _ = env
    res = client.post("/api/auth/login", json=LOGIN)
    assert res.status_code == 200
    assert set(res.json()) == {"access_token", "token_type", "expires_at", "session_id", "user"}
    assert time.time() < res.json()["expires_at"] <= time.time() + 3601
    assert "refresh-1" not in res.text
    cookie = res.headers["set-cookie"].lower()
    assert f"nv_refresh_{res.json()['session_id'].lower()}=" in cookie and "httponly" in cookie and "samesite=lax" in cookie and "path=/api/auth" in cookie
    assert "max-age" not in cookie  # ends with the browser session unless the person chose to stay signed in


def test_keep_me_signed_in_survives_a_renewal(env):
    client, _, _ = env
    res = client.post("/api/auth/login", json={**LOGIN, "remember": True})
    assert "max-age=2592000" in res.headers["set-cookie"].lower()
    renewed = refresh(client, {"X-Session-Id": res.json()["session_id"]})
    assert "max-age=2592000" in renewed.headers["set-cookie"].lower()


def test_cookie_is_secure_in_production(env, monkeypatch):
    client, _, _ = env
    monkeypatch.setenv("ENVIRONMENT", "production")
    assert "; secure" in client.post("/api/auth/login", json=LOGIN).headers["set-cookie"].lower()


def test_refresh_renews_again_and_again(env):
    client, _, _ = env
    session = sign_in(client)
    first = refresh(client, session)
    second = refresh(client, session)
    assert [first.status_code, second.status_code] == [200, 200]
    assert first.json()["access_token"] == "access-2" and second.json()["access_token"] == "access-3"
    assert first.json()["user"]["id"] == "inv-1"


def test_refresh_without_or_with_a_rejected_cookie_ends_the_session(env):
    client, fake, _ = env
    assert client.post("/api/auth/refresh").status_code == 401
    session = sign_in(client)
    fake.valid.clear()
    res = refresh(client, session)
    assert res.status_code == 401 and "sign in again" in res.json()["detail"]
    assert not any(name.startswith("nv_refresh") for name in client.cookies)


@pytest.mark.parametrize("error", [AuthRetryableError("down", 503), AuthApiError("busy", 429, None), ConnectionError("x")])
def test_an_outage_does_not_sign_people_out(env, error):
    client, fake, _ = env
    session = sign_in(client)
    fake.error = error
    assert refresh(client, session).status_code == 503
    fake.error = None
    assert refresh(client, session).status_code == 200


def test_refresh_refuses_an_account_that_was_removed(env):
    client, _, Session = env
    session = sign_in(client)
    db = Session()
    db.query(User).delete()
    db.commit()
    db.close()
    assert refresh(client, session).status_code == 401


def test_logout_ends_the_session(env):
    client, fake, _ = env
    session = sign_in(client)
    assert client.post("/api/auth/logout", headers=session).status_code == 204
    assert fake.signed_out == [("access-2", "local")]
    assert refresh(client, session).status_code == 401
    assert client.post("/api/auth/logout", headers=session).status_code == 204  # safe to repeat


def test_local_accounts_still_sign_in_without_a_refresh_cookie(env, monkeypatch):
    client, _, _ = env
    monkeypatch.setattr(auth, "_session_client", lambda: None)
    res = client.post("/api/auth/login", json=LOGIN)
    assert res.status_code == 200 and res.json()["expires_at"] > time.time() + 86400
    assert not any(name.startswith("nv_refresh") for name in client.cookies)
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {res.json()['access_token']}"}).status_code == 200


def test_register_signs_the_person_in(env):
    client, _, _ = env
    body = {"email": "new@example.in", "password": "password123", "full_name": "New Person", "role": "FOUNDER"}
    res = client.post("/api/auth/register", json=body)
    assert res.status_code == 200 and res.json()["expires_at"] > time.time()
    assert client.post("/api/auth/register", json={**body, "email": "x@example.in", "role": "REVIEWER"}).status_code == 403


# ─── Several sign-ins in one browser: tabs share cookies ─────────────────────


def test_signing_out_in_one_tab_does_not_end_another_persons_session(env):
    client, fake, _ = env
    investor, founder = sign_in(client), sign_in(client, OTHER)
    assert client.post("/api/auth/logout", headers=investor).status_code == 204
    assert len(fake.signed_out) == 1
    assert refresh(client, investor).status_code == 401
    kept = refresh(client, founder)
    assert kept.status_code == 200 and kept.json()["user"]["id"] == "fou-1"


def test_each_tab_renews_its_own_person(env):
    client, _, _ = env
    investor, founder = sign_in(client), sign_in(client, OTHER)
    for _ in range(2):
        assert refresh(client, investor).json()["user"]["id"] == "inv-1"
        assert refresh(client, founder).json()["user"]["id"] == "fou-1"


@pytest.mark.parametrize("next_person", [LOGIN, OTHER])
def test_a_late_logout_does_not_touch_the_next_sign_in(env, next_person):
    """Sign out, then sign in again at once: the logout may reach the server, or answer, after the new login."""
    client, _, _ = env
    first = sign_in(client)
    second = sign_in(client, next_person)
    late = client.post("/api/auth/logout", headers=first)
    assert second["X-Session-Id"] not in late.headers["set-cookie"]
    assert refresh(client, second).status_code == 200


def test_a_rejected_renewal_clears_only_its_own_cookie(env):
    client, fake, _ = env
    investor, founder = sign_in(client), sign_in(client, OTHER)
    del fake.valid["refresh-1"]
    assert refresh(client, investor).status_code == 401
    assert refresh(client, founder).status_code == 200


@pytest.mark.parametrize("session_id", [None, "", "x", "unknown-session-id-1234", "bad id; Path=/", "a" * 100])
def test_an_unknown_session_id_never_reaches_another_session(env, session_id):
    client, fake, _ = env
    session = sign_in(client)
    headers = {"X-Session-Id": session_id} if session_id is not None else {}
    assert client.post("/api/auth/refresh", headers=headers).status_code == 401
    assert client.post("/api/auth/logout", headers=headers).status_code == 204
    assert fake.signed_out == [] and refresh(client, session).status_code == 200


def test_old_cookies_do_not_pile_up(env):
    client, _, _ = env
    sessions = [sign_in(client) for _ in range(14)]
    assert sum(name.startswith("nv_refresh_") for name in client.cookies) == 10
    assert refresh(client, sessions[-1]).status_code == 200
    assert refresh(client, sessions[0]).status_code == 401
