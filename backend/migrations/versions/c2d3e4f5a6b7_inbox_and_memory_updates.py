"""通用消息盒子与模型记忆增量台账

Revision ID: c2d3e4f5a6b7
Revises: b7c8d9e0f1a2
Create Date: 2026-12-13
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "c2d3e4f5a6b7"
down_revision: Union[str, Sequence[str], None] = "b7c8d9e0f1a2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "inbox_messages",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("owner_kind", sa.String(length=8), nullable=False),
        sa.Column("type", sa.String(length=48), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("dedupe_key", sa.String(length=128), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("seq", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("seq"),
    )
    op.create_index("ix_inbox_messages_owner_key", "inbox_messages", ["owner_key"])
    op.create_index("ix_inbox_owner_seq", "inbox_messages", ["owner_key", "seq"])
    op.create_index("ix_inbox_owner_created", "inbox_messages", ["owner_key", "created_at"])
    op.create_index(
        "uq_inbox_dedupe",
        "inbox_messages",
        ["owner_key", "dedupe_key"],
        unique=True,
        postgresql_where=sa.text("dedupe_key IS NOT NULL"),
    )
    op.create_index(
        "ix_inbox_unread",
        "inbox_messages",
        ["owner_key"],
        postgresql_where=sa.text("read_at IS NULL"),
    )

    op.create_table(
        "memory_updates",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("owner_kind", sa.String(length=8), nullable=False),
        sa.Column("conversation_id", sa.String(length=36), nullable=False),
        sa.Column("run_id", sa.String(length=36), nullable=True),
        sa.Column("memory_id", sa.String(length=36), nullable=True),
        sa.Column("action", sa.String(length=16), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("seq", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("seq"),
    )
    op.create_index("ix_memory_updates_owner_key", "memory_updates", ["owner_key"])
    op.create_index("ix_memory_updates_conversation_id", "memory_updates", ["conversation_id"])
    op.create_index("ix_memory_updates_conv_seq", "memory_updates", ["conversation_id", "seq"])
    op.create_index("ix_memory_updates_owner_created", "memory_updates", ["owner_key", "created_at"])
    op.create_index(
        "uq_memory_updates_source",
        "memory_updates",
        ["conversation_id", "run_id", "memory_id", "action"],
        unique=True,
        postgresql_where=sa.text("run_id IS NOT NULL"),
    )

    op.add_column(
        "conversations",
        sa.Column(
            "memory_updates_seen_seq",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )


def downgrade() -> None:
    op.drop_column("conversations", "memory_updates_seen_seq")
    op.drop_index("uq_memory_updates_source", table_name="memory_updates")
    op.drop_index("ix_memory_updates_owner_created", table_name="memory_updates")
    op.drop_index("ix_memory_updates_conv_seq", table_name="memory_updates")
    op.drop_index("ix_memory_updates_conversation_id", table_name="memory_updates")
    op.drop_index("ix_memory_updates_owner_key", table_name="memory_updates")
    op.drop_table("memory_updates")
    op.drop_index("ix_inbox_unread", table_name="inbox_messages")
    op.drop_index("uq_inbox_dedupe", table_name="inbox_messages")
    op.drop_index("ix_inbox_owner_created", table_name="inbox_messages")
    op.drop_index("ix_inbox_owner_seq", table_name="inbox_messages")
    op.drop_index("ix_inbox_messages_owner_key", table_name="inbox_messages")
    op.drop_table("inbox_messages")
