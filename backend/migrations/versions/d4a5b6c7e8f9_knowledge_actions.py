"""知识库待确认操作：会话流确认后才执行

Revision ID: d4a5b6c7e8f9
Revises: c3f1a2b4d5e6
Create Date: 2026-12-16
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "d4a5b6c7e8f9"
down_revision: Union[str, Sequence[str], None] = "c3f1a2b4d5e6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "knowledge_actions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("conversation_id", sa.String(length=36), nullable=True),
        sa.Column("run_id", sa.String(length=36), nullable=True),
        sa.Column("action_type", sa.String(length=32), nullable=False),
        sa.Column("payload_json", postgresql.JSONB(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("result_json", postgresql.JSONB(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("executed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "ix_knowledge_actions_owner_status",
        "knowledge_actions",
        ["owner_key", "status"],
    )
    op.create_index(
        "ix_knowledge_actions_conversation",
        "knowledge_actions",
        ["conversation_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_knowledge_actions_conversation", table_name="knowledge_actions")
    op.drop_index("ix_knowledge_actions_owner_status", table_name="knowledge_actions")
    op.drop_table("knowledge_actions")
