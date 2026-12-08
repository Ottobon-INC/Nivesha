import os
import sys
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    env_file = os.path.join(os.path.dirname(__file__), "..", "..", ".env")
    if os.path.exists(env_file):
        with open(env_file, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    key, val = line.split("=", 1)
                    key = key.strip()
                    val = val.strip().strip('"').strip("'")
                    if key not in os.environ:
                        os.environ[key] = val

DB_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(DB_DIR, "..", "..", "nivesha.db")

_env_mode = os.environ.get("ENVIRONMENT", "development").strip().lower()
_allow_local_sqlite = os.environ.get("ALLOW_LOCAL_SQLITE", "false").strip().lower() == "true"
raw_db_url = os.environ.get("DATABASE_URL")
if raw_db_url:
    # Ensure standard postgresql prefix for SQLAlchemy
    if raw_db_url.startswith("postgres://"):
        raw_db_url = raw_db_url.replace("postgres://", "postgresql://", 1)
    DATABASE_URL = raw_db_url
elif "pytest" in sys.modules:
    DATABASE_URL = "sqlite:///:memory:"
elif _env_mode == "production" or not _allow_local_sqlite:
    raise RuntimeError(
        "DATABASE_URL is required; local SQLite (nivesha.db) is disabled. "
        "Set ALLOW_LOCAL_SQLITE=true (in non-production) to re-enable local SQLite."
    )
else:
    DATABASE_URL = f"sqlite:///{os.path.abspath(DB_PATH)}"

if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(
        DATABASE_URL,
        connect_args={"check_same_thread": False},
    )
else:
    pg_connect_args = {}
    if make_url(DATABASE_URL).get_dialect().driver == "psycopg":
        # Disable server-side prepared statements for PgBouncer / Supabase transaction pooler (port 6543)
        pg_connect_args["prepare_threshold"] = None
    engine = create_engine(
        DATABASE_URL,
        pool_pre_ping=True,
        pool_recycle=300,
        connect_args=pg_connect_args,
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
