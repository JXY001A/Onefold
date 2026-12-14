"""Artifact 预览字段

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-14
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "e5f6a7b8c9d0"
down_revision: Union[str, Sequence[str], None] = "d4e5f6a7b8c9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("artifacts", sa.Column("owner_key", sa.String(length=80), nullable=True))
    op.add_column("artifacts", sa.Column("conversation_id", sa.String(length=36), nullable=True))
    op.add_column("artifacts", sa.Column("filename", sa.String(length=255), nullable=True))
    op.add_column("artifacts", sa.Column("mime", sa.String(length=128), nullable=True))
    op.add_column("artifacts", sa.Column("sha256", sa.String(length=64), nullable=True))
    op.create_index("ix_artifacts_owner_key", "artifacts", ["owner_key"])
    op.create_index("ix_artifacts_conversation_id", "artifacts", ["conversation_id"])
    op.create_index("ix_artifacts_sha256", "artifacts", ["sha256"])
    op.create_index("ix_artifacts_owner_created", "artifacts", ["owner_key", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_artifacts_owner_created", table_name="artifacts")
    op.drop_index("ix_artifacts_sha256", table_name="artifacts")
    op.drop_index("ix_artifacts_conversation_id", table_name="artifacts")
    op.drop_index("ix_artifacts_owner_key", table_name="artifacts")
    op.drop_column("artifacts", "sha256")
    op.drop_column("artifacts", "mime")
    op.drop_column("artifacts", "filename")
    op.drop_column("artifacts", "conversation_id")
    op.drop_column("artifacts", "owner_key")
