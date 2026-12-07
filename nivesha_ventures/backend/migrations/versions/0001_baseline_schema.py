"""Baseline schema matching backend/app/models/models.py (10 tables + RLS).

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-07
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0001_baseline"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = (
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
)


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("email", sa.String(length=128), nullable=False),
        sa.Column("password_hash", sa.String(length=256), nullable=False),
        sa.Column("full_name", sa.String(length=128), nullable=False),
        sa.Column(
            "role",
            sa.Enum("INVESTOR", "FOUNDER", "REVIEWER", name="userrole"),
            nullable=False,
        ),
        sa.Column("firm_or_company", sa.String(length=128), nullable=True),
        sa.Column("title", sa.String(length=128), nullable=True),
        sa.Column("bio", sa.Text(), nullable=True),
        sa.Column("avatar_url", sa.String(length=256), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "onboarding_questions",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("section", sa.String(length=64), nullable=False),
        sa.Column("stage", sa.String(length=32), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=False),
        sa.Column("ui_control_type", sa.String(length=32), nullable=False),
        sa.Column("is_v1_essential", sa.Boolean(), nullable=False),
        sa.Column("question_key", sa.String(length=64), nullable=False),
        sa.Column("label", sa.String(length=256), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("question_type", sa.String(length=32), nullable=False),
        sa.Column("options", sa.JSON(), nullable=True),
        sa.Column("placeholder", sa.String(length=128), nullable=True),
        sa.Column("is_mandatory", sa.Boolean(), nullable=False),
        sa.Column("order", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("question_key"),
    )

    op.create_table(
        "ventures",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("founder_id", sa.String(length=36), nullable=False),
        sa.Column("company_name", sa.String(length=128), nullable=False),
        sa.Column("tag_line", sa.String(length=256), nullable=False),
        sa.Column("business_context", sa.Text(), nullable=False),
        sa.Column("sector", sa.String(length=64), nullable=False),
        sa.Column("location", sa.String(length=64), nullable=False),
        sa.Column("stage", sa.String(length=64), nullable=False),
        sa.Column("capital_target", sa.Float(), nullable=False),
        sa.Column("ticket_min", sa.Float(), nullable=True),
        sa.Column("ticket_max", sa.Float(), nullable=True),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("capital_structures", sa.JSON(), nullable=False),
        sa.Column("pitch_deck_url", sa.String(length=256), nullable=True),
        sa.Column("video_url", sa.String(length=256), nullable=True),
        sa.Column("hero_image_url", sa.String(length=512), nullable=True),
        sa.Column("gallery_urls", sa.JSON(), nullable=False),
        sa.Column(
            "verification_status",
            sa.Enum(
                "VERIFIED",
                "PARTIALLY_VERIFIED",
                "UNDER_REVIEW",
                "DRAFT",
                name="verificationstatus",
            ),
            nullable=False,
        ),
        sa.Column("traction_metrics", sa.JSON(), nullable=False),
        sa.Column("diligence_brief", sa.JSON(), nullable=False),
        sa.Column("custom_answers", sa.JSON(), nullable=False),
        sa.Column("proposed_arrangement", sa.String(length=64), nullable=False),
        sa.Column("arrangement_details", sa.JSON(), nullable=False),
        sa.Column("operating_track_record", sa.JSON(), nullable=False),
        sa.Column("growth_plan", sa.JSON(), nullable=False),
        sa.Column("continuity_plan", sa.JSON(), nullable=False),
        sa.Column("due_diligence_findings", sa.JSON(), nullable=False),
        sa.Column("missing_information", sa.JSON(), nullable=False),
        sa.Column("venture_story", sa.JSON(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["founder_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_ventures_founder_id", "ventures", ["founder_id"], unique=False)

    op.create_table(
        "investor_mandates",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("investor_id", sa.String(length=36), nullable=False),
        sa.Column("firm_name", sa.String(length=128), nullable=False),
        sa.Column("target_sectors", sa.JSON(), nullable=False),
        sa.Column("target_stages", sa.JSON(), nullable=False),
        sa.Column("locations", sa.JSON(), nullable=False),
        sa.Column("ticket_min", sa.Float(), nullable=True),
        sa.Column("ticket_max", sa.Float(), nullable=True),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("acceptable_structures", sa.JSON(), nullable=False),
        sa.Column("thesis_summary", sa.Text(), nullable=True),
        sa.Column("preferences", sa.JSON(), nullable=False),
        sa.Column("accepted_arrangements", sa.JSON(), nullable=False),
        sa.Column("time_horizon", sa.String(length=64), nullable=False),
        sa.Column("desired_involvement", sa.String(length=64), nullable=False),
        sa.Column("willing_to_follow_up", sa.String(length=64), nullable=False),
        sa.Column("mandatory_sectors", sa.JSON(), nullable=False),
        sa.Column("mandatory_arrangements", sa.JSON(), nullable=False),
        sa.Column("flexible_preferences", sa.JSON(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["investor_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_investor_mandates_investor_id",
        "investor_mandates",
        ["investor_id"],
        unique=True,
    )

    op.create_table(
        "founder_profiles",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("founder_id", sa.String(length=36), nullable=False),
        sa.Column("role_archetype", sa.String(length=64), nullable=True),
        sa.Column("experience_years", sa.String(length=32), nullable=True),
        sa.Column("core_expertise", sa.JSON(), nullable=False),
        sa.Column("continuity_backup_plan", sa.String(length=64), nullable=True),
        sa.Column("past_resilience_verified", sa.Boolean(), nullable=False),
        sa.Column("three_year_goal", sa.String(length=64), nullable=True),
        sa.Column("biggest_bottleneck", sa.String(length=64), nullable=True),
        sa.Column("investor_involvement_pref", sa.String(length=64), nullable=True),
        sa.Column("update_cadence", sa.String(length=64), nullable=True),
        sa.Column("ai_summary", sa.Text(), nullable=True),
        sa.Column("raw_discovery_answers", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["founder_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_founder_profiles_founder_id",
        "founder_profiles",
        ["founder_id"],
        unique=True,
    )

    op.create_table(
        "investor_profiles",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("investor_id", sa.String(length=36), nullable=False),
        sa.Column("investor_type", sa.String(length=64), nullable=True),
        sa.Column("investing_capacity_type", sa.String(length=32), nullable=True),
        sa.Column("professional_background", sa.JSON(), nullable=False),
        sa.Column("past_private_investments", sa.Boolean(), nullable=True),
        sa.Column("experience_level", sa.String(length=32), nullable=True),
        sa.Column("prior_structures_used", sa.JSON(), nullable=False),
        sa.Column("evaluation_priorities", sa.JSON(), nullable=False),
        sa.Column("primary_objective", sa.String(length=64), nullable=True),
        sa.Column("risk_tolerance_level", sa.String(length=64), nullable=True),
        sa.Column("risk_clarifications", sa.JSON(), nullable=False),
        sa.Column("expected_evidence", sa.JSON(), nullable=False),
        sa.Column("onboarding_completed", sa.Boolean(), nullable=False),
        sa.Column("ai_summary", sa.Text(), nullable=True),
        sa.Column("raw_discovery_answers", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["investor_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_investor_profiles_investor_id",
        "investor_profiles",
        ["investor_id"],
        unique=True,
    )

    op.create_table(
        "match_cases",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("venture_id", sa.String(length=36), nullable=False),
        sa.Column("mandate_id", sa.String(length=36), nullable=False),
        sa.Column("venture_version", sa.Integer(), nullable=False),
        sa.Column("mandate_version", sa.Integer(), nullable=False),
        sa.Column(
            "outcome",
            sa.Enum(
                "POTENTIALLY_SUITABLE",
                "UNSUITABLE",
                "NEEDS_MORE_INFORMATION",
                name="matchoutcome",
            ),
            nullable=False,
        ),
        sa.Column("compatibility_reasons", sa.JSON(), nullable=False),
        sa.Column("mandatory_mismatches", sa.JSON(), nullable=False),
        sa.Column("trade_offs", sa.JSON(), nullable=False),
        sa.Column("missing_information", sa.JSON(), nullable=False),
        sa.Column("rule_results", sa.JSON(), nullable=False),
        sa.Column(
            "review_stage",
            sa.Enum(
                "DRAFT",
                "AWAITING_REVIEW",
                "APPROVED_FOR_FACILITATION",
                "APPOINTMENT_REQUESTED",
                "APPOINTMENT_SCHEDULED",
                "CLOSED",
                name="reviewstage",
            ),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["mandate_id"], ["investor_mandates.id"]),
        sa.ForeignKeyConstraint(["venture_id"], ["ventures.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_match_cases_mandate_id", "match_cases", ["mandate_id"], unique=False)
    op.create_index("ix_match_cases_venture_id", "match_cases", ["venture_id"], unique=False)

    op.create_table(
        "connections",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("venture_id", sa.String(length=36), nullable=False),
        sa.Column("investor_id", sa.String(length=36), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "REQUESTED",
                "APPROVED",
                "CONNECTED",
                "DECLINED",
                name="connectionstatus",
            ),
            nullable=False,
        ),
        sa.Column(
            "requested_by",
            sa.Enum("INVESTOR", "FOUNDER", "REVIEWER", name="userrole"),
            nullable=False,
        ),
        sa.Column("investor_consent", sa.Boolean(), nullable=False),
        sa.Column("founder_consent", sa.Boolean(), nullable=False),
        sa.Column("reviewer_approved", sa.Boolean(), nullable=False),
        sa.Column("request_note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("connected_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["investor_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["venture_id"], ["ventures.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_connections_investor_id", "connections", ["investor_id"], unique=False)
    op.create_index("ix_connections_venture_id", "connections", ["venture_id"], unique=False)

    op.create_table(
        "appointment_requests",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("match_case_id", sa.String(length=36), nullable=True),
        sa.Column("venture_id", sa.String(length=36), nullable=False),
        sa.Column("investor_id", sa.String(length=36), nullable=False),
        sa.Column("founder_id", sa.String(length=36), nullable=False),
        sa.Column(
            "requested_by",
            sa.Enum("INVESTOR", "FOUNDER", "REVIEWER", name="userrole"),
            nullable=False,
        ),
        sa.Column("meeting_purpose", sa.String(length=256), nullable=False),
        sa.Column("sharing_scope", sa.String(length=256), nullable=False),
        sa.Column("preferred_times", sa.JSON(), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "REQUESTED",
                "CONFIRMED_SIMULATED",
                "DECLINED",
                name="appointmentstatus",
            ),
            nullable=False,
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["founder_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["investor_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["match_case_id"], ["match_cases.id"]),
        sa.ForeignKeyConstraint(["venture_id"], ["ventures.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_appointment_requests_founder_id", "appointment_requests", ["founder_id"], unique=False)
    op.create_index("ix_appointment_requests_investor_id", "appointment_requests", ["investor_id"], unique=False)
    op.create_index("ix_appointment_requests_match_case_id", "appointment_requests", ["match_case_id"], unique=False)
    op.create_index("ix_appointment_requests_venture_id", "appointment_requests", ["venture_id"], unique=False)

    op.create_table(
        "messages",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("connection_id", sa.String(length=36), nullable=False),
        sa.Column("sender_id", sa.String(length=36), nullable=False),
        sa.Column("recipient_id", sa.String(length=36), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("is_read", sa.Boolean(), nullable=False),
        sa.Column("timestamp", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["connection_id"], ["connections.id"]),
        sa.ForeignKeyConstraint(["recipient_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["sender_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_messages_connection_id", "messages", ["connection_id"], unique=False)
    op.create_index("ix_messages_recipient_id", "messages", ["recipient_id"], unique=False)
    op.create_index("ix_messages_sender_id", "messages", ["sender_id"], unique=False)

    if op.get_bind().dialect.name == "postgresql":
        for table in TABLES:
            op.execute(f"ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY")
            op.execute(
                f"""
                DO $$ BEGIN
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
                        REVOKE ALL ON public.{table} FROM anon;
                    END IF;
                    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
                        REVOKE ALL ON public.{table} FROM authenticated;
                    END IF;
                END $$
                """
            )


def downgrade() -> None:
    op.drop_table("messages")
    op.drop_table("appointment_requests")
    op.drop_table("connections")
    op.drop_table("match_cases")
    op.drop_table("investor_profiles")
    op.drop_table("founder_profiles")
    op.drop_table("investor_mandates")
    op.drop_table("ventures")
    op.drop_table("onboarding_questions")
    op.drop_table("users")

    if op.get_bind().dialect.name == "postgresql":
        for enum_name in (
            "appointmentstatus",
            "reviewstage",
            "matchoutcome",
            "verificationstatus",
            "connectionstatus",
            "userrole",
        ):
            op.execute(f"DROP TYPE IF EXISTS {enum_name}")
