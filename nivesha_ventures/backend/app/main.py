import os
import sys
from typing import List
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from app.models.database import Base, engine, SessionLocal
from app.models.models import User, UserRole
from app.seed.seed_data import seed_database

from app.api.auth import router as auth_router, get_current_user, get_jwt_secret
from app.api.ventures import router as ventures_router
from app.api.investors import router as investors_router
from app.api.connections import router as connections_router
from app.api.messages import router as messages_router
from app.api.ai_chat import router as ai_router
from app.api.accounts import router as accounts_router
from app.api.correction_requests import router as correction_requests_router
from app.api.enquiries import router as enquiries_router
from app.api.onboarding import router as onboarding_router
from app.api.matches import router as matches_router
from app.api.appointments import router as appointments_router
from app.api.platform_config import router as config_router


def get_environment() -> str:
    return os.environ.get("ENVIRONMENT", "development").strip().lower()


def is_production_env() -> bool:
    return get_environment() == "production"


def should_auto_seed_demo() -> bool:
    """Only allow automatic demo user/venture seeding outside production when explicitly enabled."""
    if is_production_env():
        return False
    return os.environ.get("ALLOW_DEMO_SEED", "true").strip().lower() == "true"


def is_dev_reset_allowed() -> bool:
    """Disallow destructive database reset in production or when explicitly disabled."""
    if is_production_env():
        return False
    return os.environ.get("ALLOW_DEV_RESET", "true").strip().lower() == "true"


def get_allowed_cors_origins() -> List[str]:
    """Return strict CORS origins list, never pairing wildcard '*' with credentials."""
    raw = os.environ.get("CORS_ORIGINS", "").strip()
    if raw:
        return [origin.strip() for origin in raw.split(",") if origin.strip() and origin.strip() != "*"]
    if is_production_env():
        return []
    return [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
    ]


def should_create_all_on_startup(bind_engine) -> bool:
    """Only auto-create schema via metadata.create_all() for local SQLite development."""
    return getattr(bind_engine.dialect, "name", "") == "sqlite"


@asynccontextmanager
async def lifespan(app: FastAPI):
    if "pytest" in sys.modules:
        yield
        return

    if is_production_env():
        if not os.environ.get("DATABASE_URL", "").strip():
            raise RuntimeError("DATABASE_URL must be configured when ENVIRONMENT=production.")
        get_jwt_secret()

    # Auto-create tables for local SQLite dev only; Postgres/Supabase uses canonical SQL / Alembic.
    if should_create_all_on_startup(engine):
        Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        user_count = db.query(User).count()
        if user_count == 0 and should_auto_seed_demo():
            seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="Nivesha Ventures Platform API",
    description="Independently verified venture discovery, founder showcases, investor cards, AI diligence assistant, and direct messaging.",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_cors_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

# Register routers with /api prefix
app.include_router(auth_router, prefix="/api")
app.include_router(accounts_router, prefix="/api")
app.include_router(correction_requests_router, prefix="/api")
app.include_router(enquiries_router, prefix="/api")
app.include_router(ventures_router, prefix="/api")
app.include_router(investors_router, prefix="/api")
app.include_router(connections_router, prefix="/api")
app.include_router(messages_router, prefix="/api")
app.include_router(ai_router, prefix="/api")
app.include_router(onboarding_router, prefix="/api")
app.include_router(matches_router, prefix="/api")
app.include_router(appointments_router, prefix="/api")
app.include_router(config_router, prefix="/api")


@app.post("/api/dev/reset")
def reset_database(current_user: User = Depends(get_current_user)):
    """Restricted development-only database reset, requiring REVIEWER authorization."""
    if not is_dev_reset_allowed():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Development database reset is disabled in this environment.",
        )
    if current_user.role != UserRole.REVIEWER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only authorized platform reviewers can trigger a development database reset.",
        )
    db = SessionLocal()
    try:
        seed_database(db)
        return {"status": "SUCCESS", "message": "Nivesha platform database reset and re-seeded."}
    finally:
        db.close()


@app.get("/")
def root():
    return {
        "platform": "Nivesha Ventures",
        "tagline": "Indian ventures, independently verified and clearly told.",
        "status": "ONLINE",
        "docs": "/docs",
    }
