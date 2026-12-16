"""对齐历史 schema 漂移：清理废弃表并补齐模型声明的单列索引

Revision ID: c3f1a2b4d5e6
Revises: b8d9e0f1a2b3
Create Date: 2026-12-16
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "c3f1a2b4d5e6"
down_revision: Union[str, Sequence[str], None] = "b8d9e0f1a2b3"
branch_labels = None
depends_on = None

# 模型里 index=True 生成、但历史迁移未创建的单列索引
_INDEXES = (
    ("ix_documents_owner_key", "documents", "owner_key"),
    ("ix_chunks_owner_key", "chunks", "owner_key"),
    ("ix_chunks_parent_id", "chunks", "parent_id"),
    ("ix_conversation_skills_owner_key", "conversation_skills", "owner_key"),
    ("ix_conversation_skill_changes_conversation_id", "conversation_skill_changes", "conversation_id"),
    ("ix_conversation_skill_changes_owner_key", "conversation_skill_changes", "owner_key"),
)


def upgrade() -> None:
    op.execute("DROP TABLE IF EXISTS access_requests")
    for name, table, column in _INDEXES:
        op.execute(f'CREATE INDEX IF NOT EXISTS "{name}" ON "{table}" ("{column}")')


def downgrade() -> None:
    for name, _table, _column in reversed(_INDEXES):
        op.execute(f'DROP INDEX IF EXISTS "{name}"')
    op.create_table(
        "access_requests",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=True),
        sa.Column("contact", sa.String(length=128), nullable=True),
        sa.Column("purpose", sa.Text(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("code", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
