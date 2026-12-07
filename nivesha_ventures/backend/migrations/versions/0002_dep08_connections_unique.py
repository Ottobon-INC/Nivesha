"""DEP-08: add unique constraint on connections (venture_id, investor_id).

Revision ID: 0002_dep08_unique
Revises: 0001_baseline
Create Date: 2026-12-07
"""
from typing import Sequence, Union

from alembic import op


revision: str = "0002_dep08_unique"
down_revision: Union[str, Sequence[str], None] = "0001_baseline"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("connections", schema=None) as batch_op:
        batch_op.create_unique_constraint(
            "uq_connections_venture_investor",
            ["venture_id", "investor_id"],
        )


def downgrade() -> None:
    with op.batch_alter_table("connections", schema=None) as batch_op:
        batch_op.drop_constraint(
            "uq_connections_venture_investor",
            type_="unique",
        )
