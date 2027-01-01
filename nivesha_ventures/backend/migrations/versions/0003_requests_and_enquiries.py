"""Add correction_requests and enquiries, and lock alembic_version. Changes no other table.

Revision ID: 0003_requests_enquiries
Revises: 0002_dep08_unique
Create Date: 2026-12-30
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "0003_requests_enquiries"
down_revision: Union[str, Sequence[str], None] = "0002_dep08_unique"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("correction_requests", "enquiries")
OPEN_REQUEST = sa.text("status IN ('PENDING', 'UNDER_REVIEW', 'CLARIFICATION_REQUIRED')")


def upgrade() -> None:
    op.create_table(
        "correction_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("venture_id", sa.String(36), sa.ForeignKey("ventures.id"), nullable=False),
        sa.Column("founder_id", sa.String(36), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("question_id", sa.String(128), nullable=False),
        sa.Column("question_title", sa.String(256), nullable=False),
        sa.Column("field_path", sa.String(256), nullable=False),
        sa.Column("current_value", sa.Text(), nullable=True),
        sa.Column("proposed_value", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("supporting_reference", sa.String(512), nullable=True),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("admin_note", sa.Text(), nullable=True),
        sa.Column("founder_reply", sa.Text(), nullable=True),
        sa.Column("decided_by", sa.String(36), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("decided_at", sa.DateTime(), nullable=True),
        sa.Column("venture_version_at_submit", sa.Integer(), nullable=False),
        sa.Column("applied_value", sa.Text(), nullable=True),
        sa.Column("applied_in_version", sa.Integer(), nullable=True),
        sa.Column("history", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_correction_requests_venture_id", "correction_requests", ["venture_id"])
    op.create_index("ix_correction_requests_founder_id", "correction_requests", ["founder_id"])
    op.create_index(
        "uq_correction_requests_open",
        "correction_requests",
        ["venture_id", "question_id"],
        unique=True,
        sqlite_where=OPEN_REQUEST,
        postgresql_where=OPEN_REQUEST,
    )

    op.create_table(
        "enquiries",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("name", sa.String(128), nullable=False),
        sa.Column("email", sa.String(256), nullable=True),
        sa.Column("phone", sa.String(32), nullable=True),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("consent_at", sa.DateTime(), nullable=True),
        sa.Column("consent_text", sa.Text(), nullable=True),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("internal_notes", sa.Text(), nullable=True),
        sa.Column("handled_by", sa.String(36), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("venture_id", sa.String(36), sa.ForeignKey("ventures.id"), nullable=True),
        sa.Column("investor_id", sa.String(36), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("history", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
    )
    for column in ("role", "email", "phone"):
        op.create_index(f"ix_enquiries_{column}", "enquiries", [column])

    # Same lock as every other table: Supabase's public API cannot read or write them, only our server can.
    # alembic_version had no lock yet. The role that runs migrations owns these tables, so it keeps full access.
    if op.get_context().dialect.name == "postgresql":
        for table in (*TABLES, "alembic_version"):
            op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
            for role in ("anon", "authenticated"):
                op.execute(
                    f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role}') "
                    f"THEN REVOKE ALL ON public.{table} FROM {role}; END IF; END $$"
                )


def downgrade() -> None:
    """Removes only these two tables; alembic_version stays locked. Export rows worth keeping first."""
    for table in reversed(TABLES):
        op.drop_table(table)
