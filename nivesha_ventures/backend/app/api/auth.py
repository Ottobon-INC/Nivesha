import os
import sys
import json
import base64
import hashlib
import hmac
import re
import secrets
import time
import uuid
import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status, Header
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from typing import Any, Optional

from app.models.database import get_db
from app.models.models import User, UserRole
from app.schemas.schemas import (
    UserRegisterRequest,
    UserLoginRequest,
    UserResponse,
    TokenResponse,
)
from app.core.supabase import create_session_client, supabase_admin, supabase_client

router = APIRouter(prefix="/auth", tags=["auth"])

_LEGACY_INSECURE_SECRET = "nivesha-ventures-platform-secret-key-2026"
_DEV_EPHEMERAL_SECRET = secrets.token_urlsafe(32)


_LOCAL_TOKEN_SECONDS = 86400 * 7  # 7 days

# The refresh token lives only in a cookie: page scripts cannot read it, and it is sent only to /api/auth/*
# Every sign-in has its own cookie, named after its session id. Tabs share cookies, so with a single one,
# signing out or renewing in one tab would end or replace the session of a different person in another tab.
REFRESH_COOKIE_PREFIX = "nv_refresh_"
_REFRESH_COOKIE_PATH = "/api/auth"
_SESSION_ID = re.compile(r"[A-Za-z0-9_-]{16,64}")
_MAX_SESSIONS_PER_BROWSER = 10
_REMEMBER_SECONDS = 86400 * 30


def is_production_env() -> bool:
    return os.environ.get("ENVIRONMENT", "development").strip().lower() == "production"


def get_jwt_secret() -> str:
    """Return signing key, failing closed in production when missing or weak."""
    configured = os.environ.get("JWT_SECRET", "").strip()
    if is_production_env():
        if not configured or configured == _LEGACY_INSECURE_SECRET or len(configured) < 32:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Server authentication secret is missing or insecurely configured for production.",
            )
        return configured
    if configured:
        return configured
    return _DEV_EPHEMERAL_SECRET


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=10)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify exact password against stored bcrypt hash with zero fallback shortcuts."""
    if not plain_password or not hashed_password:
        return False
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except Exception:
        return False


def _sign_encoded_payload(encoded: str, secret: str) -> str:
    return hmac.new(
        secret.encode("utf-8"),
        encoded.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def create_local_token(user_id: str, role: str) -> str:
    now = int(time.time())
    payload = {
        "sub": user_id,
        "role": role,
        "iat": now,
        "exp": now + _LOCAL_TOKEN_SECONDS,
    }
    encoded = base64.b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("utf-8")
    signature = _sign_encoded_payload(encoded, get_jwt_secret())
    return f"{encoded}.{signature}"


def _decode_and_verify_local_token(token: str) -> Optional[dict]:
    parts = token.split(".")
    if len(parts) != 2:
        return None
    encoded, provided_sig = parts[0], parts[1]
    if not encoded or not provided_sig:
        return None
    expected_sig = _sign_encoded_payload(encoded, get_jwt_secret())
    if not hmac.compare_digest(expected_sig, provided_sig):
        return None
    try:
        payload = json.loads(base64.b64decode(encoded).decode("utf-8"))
    except Exception:
        return None
    if not isinstance(payload, dict):
        return None
    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or exp <= time.time():
        return None
    return payload


def get_current_user(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> User:
    """Strict authentication validator requiring verified Supabase JWT or HMAC-signed local token."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please sign in.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user_id: Optional[str] = None
    verified_email: Optional[str] = None
    token_role: Optional[str] = None

    # 1. Try Supabase token verification first when token looks like a JWT (3 segments)
    if supabase_client and token.count(".") == 2:
        try:
            supabase_res = supabase_client.auth.get_user(token)
            if supabase_res and supabase_res.user:
                user_id = supabase_res.user.id
                verified_email = supabase_res.user.email
        except Exception:
            pass

    # 2. Verify HMAC-SHA256 signed local token
    if not user_id:
        payload = _decode_and_verify_local_token(token)
        if payload:
            user_id = payload.get("sub")
            token_role = payload.get("role")

    if not user_id and not verified_email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or invalid. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 3. Fetch authoritative user & role from database
    user = None
    if user_id:
        user = db.query(User).filter(User.id == user_id).first()
    if not user and verified_email:
        user = db.query(User).filter(User.email == verified_email.lower().strip()).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found. Please register or sign in again.",
        )

    if token_role is not None:
        authoritative_role = user.role.value if hasattr(user.role, "value") else str(user.role)
        if token_role != authoritative_role:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session role is no longer valid. Please sign in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    return user


def _session_client() -> Optional[Any]:
    """Supabase client for one request; None in tests and where Supabase is not configured."""
    if "pytest" in sys.modules:
        return None
    return create_session_client()


def _set_refresh_cookie(response: Response, session_id: str, refresh_token: str, remember: bool) -> None:
    response.set_cookie(
        REFRESH_COOKIE_PREFIX + session_id,
        # The first letter keeps the "Keep me signed in" choice when the token is renewed
        f"{'k' if remember else 's'}.{refresh_token}",
        max_age=_REMEMBER_SECONDS if remember else None,
        path=_REFRESH_COOKIE_PATH,
        httponly=True,
        secure=is_production_env(),
        samesite="lax",
    )


def _clear_refresh_cookie(response: Response, session_id: Optional[str]) -> None:
    if not session_id:
        return
    response.delete_cookie(
        REFRESH_COOKIE_PREFIX + session_id,
        path=_REFRESH_COOKIE_PATH,
        httponly=True,
        secure=is_production_env(),
        samesite="lax",
    )


def _start_browser_session(
    request: Request, response: Response, refresh_token: Optional[str], remember: bool
) -> Optional[str]:
    """Store the refresh token under a new session id. None when there is nothing to renew later."""
    if not refresh_token:
        return None
    # Tabs closed without signing out leave their cookie behind: keep only the most recent ones
    stored = [name for name in request.cookies if name.startswith(REFRESH_COOKIE_PREFIX)]
    for name in stored[: max(0, len(stored) - _MAX_SESSIONS_PER_BROWSER + 1)]:
        _clear_refresh_cookie(response, name[len(REFRESH_COOKIE_PREFIX):])
    session_id = secrets.token_urlsafe(16)
    _set_refresh_cookie(response, session_id, refresh_token, remember)
    return session_id


def _valid_session_id(value: Optional[str]) -> Optional[str]:
    return value if value and _SESSION_ID.fullmatch(value) else None


def _read_refresh_cookie(request: Request, session_id: Optional[str]) -> tuple[Optional[str], bool]:
    """The refresh token of this session only; never one that belongs to another sign-in in the same browser."""
    value = request.cookies.get(REFRESH_COOKIE_PREFIX + session_id) if session_id else None
    kind, _, token = (value or "").partition(".")
    if kind not in ("k", "s") or not token:
        return None, False
    return token, kind == "k"


def _session_expiry(session: Any) -> int:
    return int(getattr(session, "expires_at", None) or time.time() + (getattr(session, "expires_in", None) or 3600))


def _is_rejected_by_auth(exc: Exception) -> bool:
    """True when Supabase refused the token; False for outages and rate limits, where trying later can work."""
    if type(exc).__name__ == "AuthSessionMissingError":
        return True
    code = getattr(exc, "status", None)
    return type(exc).__name__ == "AuthApiError" and isinstance(code, int) and 400 <= code < 500 and code != 429


def _find_user(db: Session, supabase_user: Any) -> Optional[User]:
    user = db.query(User).filter(User.id == supabase_user.id).first()
    if not user and supabase_user.email:
        user = db.query(User).filter(User.email == supabase_user.email.lower().strip()).first()
    return user


@router.post("/register", response_model=TokenResponse)
def register(payload: UserRegisterRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    """Real user registration restricted to INVESTOR and FOUNDER roles only."""
    if payload.role not in (UserRole.FOUNDER, UserRole.INVESTOR):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Reviewer accounts cannot be self-registered. Please choose Founder or Investor.",
        )

    email_clean = (payload.email or "").lower().strip()
    if "@" not in email_clean or "." not in email_clean.split("@")[-1]:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Please provide a valid email address.",
        )

    full_name_clean = (payload.full_name or "").strip()
    if not full_name_clean:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Full name is required.",
        )

    if not payload.password or len(payload.password) < 8:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must be at least 8 characters long.",
        )

    # Check if user already exists in DB
    existing = db.query(User).filter(User.email == email_clean).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An account with this email address already exists. Please sign in.",
        )

    assigned_id = str(uuid.uuid4())
    access_token = None
    refresh_token = None
    expires_at = 0

    # 1. Register with Supabase Auth if available (skip external calls during pytest)
    if supabase_admin and "pytest" not in sys.modules:
        try:
            sb_user = supabase_admin.auth.admin.create_user({
                "email": email_clean,
                "password": payload.password,
                "email_confirm": True,
                "user_metadata": {
                    "full_name": full_name_clean,
                    "role": payload.role.value,
                    "firm_or_company": (payload.firm_or_company or "").strip(),
                },
            })
            if sb_user and sb_user.user:
                assigned_id = sb_user.user.id
                session_client = _session_client()
                if session_client:
                    try:
                        login_res = session_client.auth.sign_in_with_password({
                            "email": email_clean,
                            "password": payload.password,
                        })
                        if login_res and login_res.session:
                            access_token = login_res.session.access_token
                            refresh_token = login_res.session.refresh_token
                            expires_at = _session_expiry(login_res.session)
                    except Exception:
                        pass
        except Exception as e:
            err_msg = str(e)
            if "already registered" in err_msg.lower() or "already exists" in err_msg.lower():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="This email address is already registered in Supabase. Please sign in.",
                )
            print(f"[Auth Register] Supabase warning: {e}")

    # 2. Save user to database with validated role
    hashed_pwd = hash_password(payload.password)
    user = User(
        id=assigned_id,
        email=email_clean,
        password_hash=hashed_pwd,
        full_name=full_name_clean,
        role=payload.role,
        firm_or_company=(payload.firm_or_company or "").strip() or None,
        title=(payload.title or "").strip() or None,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    # 3. Generate verified local token if Supabase session was not issued
    if not access_token:
        access_token = create_local_token(user.id, user.role.value)
        expires_at = int(time.time()) + _LOCAL_TOKEN_SECONDS

    session_id = _start_browser_session(request, response, refresh_token, payload.remember)
    return TokenResponse(
        access_token=access_token,
        expires_at=expires_at,
        session_id=session_id,
        user=UserResponse.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    """Real user login with Supabase Auth verification and local bcrypt fallback."""
    email_clean = (payload.email or "").lower().strip()
    access_token = None
    refresh_token = None
    expires_at = 0
    supabase_user_id = None

    # 1. Attempt Supabase Auth login when enabled outside tests
    session_client = _session_client()
    if session_client:
        try:
            res = session_client.auth.sign_in_with_password({
                "email": email_clean,
                "password": payload.password,
            })
            if res and res.session:
                access_token = res.session.access_token
                refresh_token = res.session.refresh_token
                expires_at = _session_expiry(res.session)
                supabase_user_id = res.user.id
        except Exception:
            pass

    # 2. Fetch user from DB
    user = None
    if supabase_user_id:
        user = db.query(User).filter(User.id == supabase_user_id).first()
    if not user:
        user = db.query(User).filter(User.email == email_clean).first()

    # 3. Check password against DB if Supabase sign-in didn't produce a session
    if not access_token:
        if not user or not verify_password(payload.password, user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password. Please check your credentials.",
            )
        access_token = create_local_token(user.id, user.role.value)
        expires_at = int(time.time()) + _LOCAL_TOKEN_SECONDS

    # 4. Sync Supabase user into DB only as safe non-privileged role (never REVIEWER from metadata)
    if not user and supabase_user_id and supabase_admin and "pytest" not in sys.modules:
        try:
            sb_u = supabase_admin.auth.admin.get_user_by_id(supabase_user_id)
            meta = sb_u.user.user_metadata or {}
            role_str = str(meta.get("role", "INVESTOR")).upper().strip()
            role_enum = UserRole(role_str) if role_str in (UserRole.FOUNDER.value, UserRole.INVESTOR.value) else UserRole.INVESTOR
            user = User(
                id=supabase_user_id,
                email=email_clean,
                password_hash=hash_password(payload.password),
                full_name=meta.get("full_name", email_clean.split("@")[0]),
                role=role_enum,
                firm_or_company=meta.get("firm_or_company", ""),
            )
            db.add(user)
            db.commit()
            db.refresh(user)
        except Exception as e:
            print(f"[Auth Login Sync] Warning: {e}")

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account profile could not be located. Please contact support.",
        )

    session_id = _start_browser_session(request, response, refresh_token, payload.remember)
    return TokenResponse(
        access_token=access_token,
        expires_at=expires_at,
        session_id=session_id,
        user=UserResponse.model_validate(user),
    )


def _session_ended(session_id: Optional[str]) -> JSONResponse:
    ended = JSONResponse(
        status_code=status.HTTP_401_UNAUTHORIZED,
        content={"detail": "Your session has ended. Please sign in again."},
        headers={"WWW-Authenticate": "Bearer"},
    )
    _clear_refresh_cookie(ended, session_id)
    return ended


@router.post("/refresh", response_model=TokenResponse)
def refresh_session(
    request: Request,
    response: Response,
    x_session_id: Optional[str] = Header(None),
    db: Session = Depends(get_db),
):
    """Exchange the refresh cookie for a new access token. 401 means the person has to sign in again."""
    session_id = _valid_session_id(x_session_id)
    refresh_token, remember = _read_refresh_cookie(request, session_id)
    session_client = _session_client()
    if not refresh_token or not session_client:
        return _session_ended(session_id)

    try:
        session = session_client.auth.refresh_session(refresh_token).session
    except Exception as exc:
        if _is_rejected_by_auth(exc):
            return _session_ended(session_id)
        # Supabase is unreachable or busy: keep the cookie, so the session survives a short outage
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Your session could not be renewed right now. Please try again in a moment.",
        ) from exc

    user = _find_user(db, session.user) if session and session.user else None
    if not user:
        return _session_ended(session_id)

    _set_refresh_cookie(response, session_id, session.refresh_token, remember)
    return TokenResponse(
        access_token=session.access_token,
        expires_at=_session_expiry(session),
        session_id=session_id,
        user=UserResponse.model_validate(user),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, x_session_id: Optional[str] = Header(None)):
    """End this one session at Supabase and clear its cookie. Always succeeds for the browser."""
    session_id = _valid_session_id(x_session_id)
    refresh_token, _ = _read_refresh_cookie(request, session_id)
    session_client = _session_client()
    if refresh_token and session_client:
        try:
            session = session_client.auth.refresh_session(refresh_token).session
            session_client.auth.admin.sign_out(session.access_token, "local")
        except Exception as exc:
            print(f"[Auth Logout] Session could not be ended at Supabase: {type(exc).__name__}")
    done = Response(status_code=status.HTTP_204_NO_CONTENT)
    _clear_refresh_cookie(done, session_id)
    return done


@router.get("/me", response_model=UserResponse)
def get_current_user_profile(current_user: User = Depends(get_current_user)):
    """Retrieve the currently authenticated user profile."""
    return UserResponse.model_validate(current_user)
