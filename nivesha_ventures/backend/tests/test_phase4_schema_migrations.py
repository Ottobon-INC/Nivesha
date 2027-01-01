from pathlib import Path
import sqlite3

from alembic import command
from alembic.config import Config
from sqlalchemy import create_mock_engine

from app.main import should_create_all_on_startup


BACKEND_DIR = Path(__file__).resolve().parents[1]
NIVESHA_DIR = BACKEND_DIR.parent


def test_requirements_txt_complete_and_no_psycopg2():
    req_path = BACKEND_DIR / "requirements.txt"
    assert req_path.exists()
    content = req_path.read_text(encoding="utf-8")
    lines = [
        line.strip().lower()
        for line in content.splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    joined = "\n".join(lines)

    assert "psycopg2" not in joined
    required = [
        "fastapi==",
        "uvicorn[standard]==",
        "sqlalchemy==",
        "pydantic==",
        "email-validator==",
        "bcrypt==",
        "httpx==",
        "python-dotenv==",
        "supabase==",
        "psycopg[binary]==",
        "alembic==",
        "pytest==",
    ]
    for pkg in required:
        assert any(line.startswith(pkg) for line in lines), f"Missing pinned package {pkg}"


def test_canonical_sql_and_deprecated_schema_cleanup():
    assert not (NIVESHA_DIR / "supabase_schema.sql").exists()
    assert not (BACKEND_DIR / "supabase_schema.sql").exists()

    create_sql = (BACKEND_DIR / "nivesha_create_tables.sql").read_text(encoding="utf-8")
    assert "ENABLE ROW LEVEL SECURITY" in create_sql
    assert "REVOKE ALL ON public.%I FROM anon" in create_sql
    assert "REVOKE ALL ON public.%I FROM authenticated" in create_sql

    assert (BACKEND_DIR / "supabase_lockdown.sql").exists()

    reset_sql = (BACKEND_DIR / "nivesha_reset_tables.sql").read_text(encoding="utf-8")
    assert "DESTRUCTIVE" in reset_sql.upper()
    assert "LOCAL" in reset_sql.upper()


def test_env_example_uses_session_pooler_port_5432():
    env_example = (BACKEND_DIR / ".env.example").read_text(encoding="utf-8")
    assert ":5432/" in env_example
    assert "DATABASE_URL=" in env_example
    for var in (
        "ENVIRONMENT=",
        "JWT_SECRET=",
        "CORS_ORIGINS=",
        "ALLOW_DEMO_SEED=",
        "ALLOW_DEV_RESET=",
    ):
        assert var in env_example, f"Missing {var} in backend/.env.example"


def test_create_all_on_startup_sqlite_only():
    sqlite_engine = create_mock_engine("sqlite:///:memory:", lambda *a, **kw: None)
    pg_engine = create_mock_engine("postgresql+psycopg://localhost/db", lambda *a, **kw: None)
    assert should_create_all_on_startup(sqlite_engine) is True
    assert should_create_all_on_startup(pg_engine) is False


def test_alembic_migrations_sqlite_upgrade_and_dep08_unique_constraint(tmp_path, monkeypatch):
    db_file = tmp_path / "alembic_local.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))

    command.upgrade(cfg, "head")

    conn = sqlite3.connect(db_file)
    try:
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        expected_tables = {
            "users",
            "ventures",
            "investor_mandates",
            "match_cases",
            "appointment_requests",
            "connections",
            "messages",
            "founder_profiles",
            "investor_profiles",
            "onboarding_questions",
            "alembic_version",
        }
        assert expected_tables.issubset(tables)

        # DEP-08 unique constraint rejects duplicate (venture_id, investor_id)
        conn.execute(
            "INSERT INTO users (id, email, password_hash, full_name, role) VALUES ('u-f', 'f@nivesha.in', 'h', 'Founder', 'FOUNDER')"
        )
        conn.execute(
            "INSERT INTO users (id, email, password_hash, full_name, role) VALUES ('u-i', 'i@nivesha.in', 'h', 'Investor', 'INVESTOR')"
        )
        conn.execute(
            """
            INSERT INTO ventures (
                id, founder_id, company_name, tag_line, business_context, sector, location, stage,
                capital_target, currency, capital_structures, gallery_urls, verification_status,
                traction_metrics, diligence_brief, custom_answers, proposed_arrangement,
                arrangement_details, operating_track_record, growth_plan, continuity_plan,
                due_diligence_findings, missing_information, venture_story, version
            ) VALUES (
                'v-1', 'u-f', 'Co', '', '', 'RESTAURANTS', 'Bengaluru', 'Seed',
                1000000, 'INR', '[]', '[]', 'UNDER_REVIEW',
                '[]', '{}', '{}', 'LOAN',
                '{}', '{}', '{}', '{}',
                '{}', '[]', '{}', 1
            )
            """
        )
        conn.execute(
            """
            INSERT INTO connections (
                id, venture_id, investor_id, status, requested_by,
                investor_consent, founder_consent, reviewer_approved
            ) VALUES ('c-1', 'v-1', 'u-i', 'REQUESTED', 'INVESTOR', 1, 0, 0)
            """
        )
        failed = False
        try:
            conn.execute(
                """
                INSERT INTO connections (
                    id, venture_id, investor_id, status, requested_by,
                    investor_consent, founder_consent, reviewer_approved
                ) VALUES ('c-2', 'v-1', 'u-i', 'REQUESTED', 'INVESTOR', 1, 0, 0)
                """
            )
        except sqlite3.IntegrityError:
            failed = True
        assert failed is True
    finally:
        conn.close()

    command.downgrade(cfg, "0001_baseline")


def test_alembic_postgres_offline_sql_includes_rls(capsys, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql+psycopg://postgres:pass@localhost:5432/postgres")
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))

    command.upgrade(cfg, "head", sql=True)
    sql_text = capsys.readouterr().out

    assert "CREATE TABLE users" in sql_text
    assert "ENABLE ROW LEVEL SECURITY" in sql_text
    assert "REVOKE ALL ON public.users FROM anon" in sql_text
    assert "REVOKE ALL ON public.connections FROM authenticated" in sql_text
    assert "uq_connections_venture_investor" in sql_text
    assert "ALTER TABLE public.alembic_version ENABLE ROW LEVEL SECURITY" in sql_text
    assert "REVOKE ALL ON public.alembic_version FROM anon" in sql_text


def test_migration_0003_matches_the_models_and_can_be_undone(tmp_path, monkeypatch):
    """The two new tables are the same whether made by the migration or by the models, and nothing else changes."""
    from sqlalchemy import create_engine, inspect

    from app.models.models import Base

    def shape(url, name):
        view = inspect(create_engine(url))
        return (
            {(c["name"], str(c["type"]), c["nullable"]) for c in view.get_columns(name)},
            {(i["name"], tuple(i["column_names"]), bool(i["unique"])) for i in view.get_indexes(name)},
        )

    migrated, modelled = (f"sqlite:///{(tmp_path / n).as_posix()}" for n in ("migrated.db", "modelled.db"))
    monkeypatch.setenv("DATABASE_URL", migrated)
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    command.upgrade(cfg, "0002_dep08_unique")
    before = set(inspect(create_engine(migrated)).get_table_names())
    command.upgrade(cfg, "head")
    Base.metadata.create_all(create_engine(modelled))
    for table in ("correction_requests", "enquiries"):
        assert shape(migrated, table) == shape(modelled, table)
    command.downgrade(cfg, "0002_dep08_unique")
    assert set(inspect(create_engine(migrated)).get_table_names()) == before


def test_new_tables_are_locked_in_every_sql_script():
    for name in ("nivesha_create_tables.sql", "supabase_lockdown.sql", "nivesha_reset_tables.sql"):
        sql = (BACKEND_DIR / name).read_text(encoding="utf-8")
        assert "'correction_requests','enquiries'" in sql, name
