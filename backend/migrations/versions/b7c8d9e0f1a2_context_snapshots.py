"""上下文洞察快照

Revision ID: b7c8d9e0f1a2
Revises: f0a1b2c3d4e5
Create Date: 2026-12-12

按 Run + step 保存每次模型调用的上下文结构；正文只存预览，按 source 回源。
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "b7c8d9e0f1a2"
down_revision: Union[str, Sequence[str], None] = "f0a1b2c3d4e5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "context_snapshots",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("run_id", sa.String(length=36), nullable=False),
        sa.Column("conversation_id", sa.String(length=36), nullable=False),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("turn_no", sa.Integer(), nullable=False),
        sa.Column("step_no", sa.Integer(), nullable=False),
        sa.Column("model", sa.String(length=64), nullable=False),
        sa.Column("tokens_in", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("tokens_out", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cache_hit_tokens", sa.Integer(), nullable=True),
        sa.Column("cache_miss_tokens", sa.Integer(), nullable=True),
        sa.Column("estimated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("payload_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("payload_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("truncated", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_context_snapshots_run_step", "context_snapshots", ["run_id", "step_no"], unique=True)
    op.create_index("ix_context_snapshots_conversation", "context_snapshots", ["conversation_id", "created_at"])
    op.create_index("ix_context_snapshots_created", "context_snapshots", ["created_at"])
    op.create_index("ix_context_snapshots_run_id", "context_snapshots", ["run_id"])


def downgrade() -> None:
    op.drop_index("ix_context_snapshots_run_id", table_name="context_snapshots")
    op.drop_index("ix_context_snapshots_created", table_name="context_snapshots")
    op.drop_index("ix_context_snapshots_conversation", table_name="context_snapshots")
    op.drop_index("uq_context_snapshots_run_step", table_name="context_snapshots")
    op.drop_table("context_snapshots")
