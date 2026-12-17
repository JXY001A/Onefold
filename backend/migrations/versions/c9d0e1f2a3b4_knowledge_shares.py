"""知识页固定分享链接表

Revision ID: c9d0e1f2a3b4
Revises: e6f7a8b9c0d1
Create Date: 2026-12-17
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "c9d0e1f2a3b4"
down_revision: Union[str, Sequence[str], None] = "e6f7a8b9c0d1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "knowledge_shares",
        sa.Column("token", sa.String(length=64), primary_key=True),
        sa.Column("page_id", sa.String(length=36), nullable=False),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_shares_owner_key", "knowledge_shares", ["owner_key"])
    op.create_index("uq_knowledge_shares_page", "knowledge_shares", ["page_id"], unique=True)


def downgrade() -> None:
    op.drop_index("uq_knowledge_shares_page", table_name="knowledge_shares")
    op.drop_index("ix_knowledge_shares_owner_key", table_name="knowledge_shares")
    op.drop_table("knowledge_shares")
