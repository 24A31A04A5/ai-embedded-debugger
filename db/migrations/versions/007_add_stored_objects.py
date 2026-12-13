"""Add stored_objects table for the bounded PostgreSQL storage backend

Additive only: creates one new table and index. Existing tables and data are untouched.
Used only when STORAGE_BACKEND=postgres.

Revision ID: 007_add_stored_objects
Revises: 006_add_analytics_events
Create Date: 2026-12-13 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "007_add_stored_objects"
down_revision: Union[str, None] = "006_add_analytics_events"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "stored_objects",
        sa.Column("storage_key", sa.String(length=512), nullable=False),
        sa.Column("project_id", sa.UUID(), nullable=True),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("content_type", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("storage_key"),
        sa.CheckConstraint("size_bytes >= 0", name="ck_stored_objects_size_nonneg"),
    )
    op.create_index("ix_stored_objects_project_id", "stored_objects", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_stored_objects_project_id", table_name="stored_objects")
    op.drop_table("stored_objects")
