"""Add scheduled price emails.

Same approach as 0003 (tables are also created by SQLModel's create_all at
startup, which runs after migrations):
- an existing database gets the table if it lacks it;
- a fresh database (no "user" table yet) is left alone: create_all builds
  everything, this table included, right after.

Revision ID: 0006_price_schedules
Revises: 0005_merge_alerts_and_blog
Create Date: 2026-12-10
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0006_price_schedules"
down_revision: Union[str, None] = "0005_merge_alerts_and_blog"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PRICE = sa.Numeric(30, 12)
INDEXES = {
    "ix_price_schedule_user_id": "user_id",
    "ix_price_schedule_is_active": "is_active",
    "ix_price_schedule_next_send_at": "next_send_at",
}


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("user") or inspector.has_table("price_schedule"):
        return

    op.create_table(
        "price_schedule",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("user.id"), nullable=False),
        sa.Column("coin_id", sa.String(length=100), nullable=False),
        sa.Column("coin_symbol", sa.String(length=50), nullable=False),
        sa.Column("coin_name", sa.String(length=200), nullable=False),
        sa.Column("coin_image", sa.String(length=500), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("frequency", sa.String(length=6), nullable=False),
        sa.Column("weekday", sa.Integer(), nullable=True),
        sa.Column("hour", sa.Integer(), nullable=False),
        sa.Column("minute", sa.Integer(), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("next_send_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_sent_price", PRICE, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    for name, column in INDEXES.items():
        op.create_index(name, "price_schedule", [column])


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("price_schedule"):
        return
    existing = {index["name"] for index in inspector.get_indexes("price_schedule")}
    for name in INDEXES:
        if name in existing:
            op.drop_index(name, table_name="price_schedule")
    op.drop_table("price_schedule")
