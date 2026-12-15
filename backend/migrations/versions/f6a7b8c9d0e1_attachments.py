"""会话附件与解析结果

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-15
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "f6a7b8c9d0e1"
down_revision: Union[str, Sequence[str], None] = "e5f6a7b8c9d0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "attachments",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("conversation_id", sa.String(length=36), nullable=True),
        sa.Column("run_id", sa.String(length=36), nullable=True),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("mime", sa.String(length=128), nullable=True),
        sa.Column("size", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sha256", sa.String(length=64), nullable=True),
        sa.Column("path", sa.String(length=512), nullable=False),
        sa.Column("workspace_path", sa.String(length=512), nullable=True),
        sa.Column("kind", sa.String(length=16), nullable=False, server_default="file"),
        sa.Column("parse_status", sa.String(length=16), nullable=False, server_default="uploaded"),
        sa.Column("parse_source", sa.String(length=32), nullable=True),
        sa.Column("extracted_text", sa.Text(), nullable=True),
        sa.Column("vision_summary", sa.Text(), nullable=True),
        sa.Column("parse_error", sa.Text(), nullable=True),
        sa.Column("meta_json", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("worker_id", sa.String(length=64), nullable=True),
        sa.Column("lease_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_attachments_owner_key", "attachments", ["owner_key"])
    op.create_index("ix_attachments_sha256", "attachments", ["sha256"])
    op.create_index("ix_attachments_owner_created", "attachments", ["owner_key", "created_at"])
    op.create_index("ix_attachments_conversation", "attachments", ["conversation_id"])
    op.create_index("ix_attachments_run", "attachments", ["run_id"])
    op.create_index("ix_attachments_status_lease", "attachments", ["parse_status", "lease_until"])


def downgrade() -> None:
    op.drop_index("ix_attachments_status_lease", table_name="attachments")
    op.drop_index("ix_attachments_run", table_name="attachments")
    op.drop_index("ix_attachments_conversation", table_name="attachments")
    op.drop_index("ix_attachments_owner_created", table_name="attachments")
    op.drop_index("ix_attachments_sha256", table_name="attachments")
    op.drop_index("ix_attachments_owner_key", table_name="attachments")
    op.drop_table("attachments")
