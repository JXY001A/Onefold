"""Skill 两层、会话选择与增量台账

Revision ID: d4e5f6a7b8c9
Revises: c2d3e4f5a6b7
Create Date: 2026-12-14
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, Sequence[str], None] = "c2d3e4f5a6b7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("skills", sa.Column("owner_key", sa.String(length=80), nullable=True))
    op.add_column("skills", sa.Column("created_by", sa.String(length=80), nullable=True))
    op.add_column(
        "skills",
        sa.Column("visibility", sa.String(length=16), nullable=False, server_default="personal"),
    )
    op.add_column(
        "skills",
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column(
        "skills",
        sa.Column("status", sa.String(length=16), nullable=False, server_default="active"),
    )
    op.add_column(
        "skills",
        sa.Column("has_script", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "skills",
        sa.Column("script_runtimes", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "skills",
        sa.Column("unsupported_scripts", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("skills", sa.Column("content_hash", sa.String(length=64), nullable=True))
    op.add_column(
        "skills",
        sa.Column("size", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "skills",
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
    )

    # 旧数据：有 owner_id 的视为个人 Skill，无 owner_id 的视为公共 Skill
    op.execute(
        "UPDATE skills SET owner_key = 'user:' || owner_id, created_by = 'user:' || owner_id "
        "WHERE owner_id IS NOT NULL"
    )
    op.execute(
        "UPDATE skills SET visibility = 'public' WHERE owner_id IS NULL"
    )
    op.execute("UPDATE skills SET updated_at = created_at WHERE updated_at IS NULL")
    op.alter_column("skills", "updated_at", nullable=False)
    op.create_index("ix_skills_owner_key", "skills", ["owner_key"])
    op.create_index("ix_skills_created_by", "skills", ["created_by"])
    op.create_index(
        "uq_skill_public_name",
        "skills",
        ["name"],
        unique=True,
        postgresql_where=sa.text("visibility = 'public' AND status = 'active'"),
    )
    op.create_index(
        "uq_skill_personal_name",
        "skills",
        ["owner_key", "name"],
        unique=True,
        postgresql_where=sa.text("visibility = 'personal' AND status = 'active'"),
    )
    op.create_index(
        "ix_skills_visibility_status",
        "skills",
        ["visibility", "status", "updated_at"],
    )
    op.drop_index("ix_skills_owner_id", table_name="skills")
    op.drop_column("skills", "owner_id")

    op.add_column(
        "conversations",
        sa.Column("skills_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "conversations",
        sa.Column("skills_snapshot_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "conversations",
        sa.Column(
            "skills_initialized",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "conversations",
        sa.Column(
            "skill_changes_seen_seq",
            sa.BigInteger(),
            nullable=False,
            server_default="0",
        ),
    )

    op.create_table(
        "conversation_skills",
        sa.Column("conversation_id", sa.String(length=36), nullable=False),
        sa.Column("skill_id", sa.String(length=36), nullable=False),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("selected_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("conversation_id", "skill_id"),
    )
    op.create_index(
        "ix_conversation_skills_owner",
        "conversation_skills",
        ["owner_key", "conversation_id"],
    )

    op.create_table(
        "conversation_skill_changes",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("conversation_id", sa.String(length=36), nullable=False),
        sa.Column("skill_id", sa.String(length=36), nullable=False),
        sa.Column("action", sa.String(length=16), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("seq", sa.BigInteger(), sa.Identity(always=False), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("seq"),
    )
    op.create_index(
        "ix_conversation_skill_changes_conv_seq",
        "conversation_skill_changes",
        ["conversation_id", "seq"],
    )
    op.create_index(
        "ix_conversation_skill_changes_owner_created",
        "conversation_skill_changes",
        ["owner_key", "created_at"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_conversation_skill_changes_owner_created",
        table_name="conversation_skill_changes",
    )
    op.drop_index(
        "ix_conversation_skill_changes_conv_seq",
        table_name="conversation_skill_changes",
    )
    op.drop_table("conversation_skill_changes")
    op.drop_index("ix_conversation_skills_owner", table_name="conversation_skills")
    op.drop_table("conversation_skills")

    op.drop_column("conversations", "skill_changes_seen_seq")
    op.drop_column("conversations", "skills_initialized")
    op.drop_column("conversations", "skills_snapshot_at")
    op.drop_column("conversations", "skills_snapshot")

    op.add_column("skills", sa.Column("owner_id", sa.String(length=36), nullable=True))
    op.execute(
        "UPDATE skills SET owner_id = substring(owner_key from 6) "
        "WHERE owner_key LIKE 'user:%'"
    )
    op.create_index("ix_skills_owner_id", "skills", ["owner_id"])
    op.drop_index("ix_skills_visibility_status", table_name="skills")
    op.drop_index("uq_skill_personal_name", table_name="skills")
    op.drop_index("uq_skill_public_name", table_name="skills")
    op.drop_index("ix_skills_created_by", table_name="skills")
    op.drop_index("ix_skills_owner_key", table_name="skills")
    op.drop_column("skills", "updated_at")
    op.drop_column("skills", "size")
    op.drop_column("skills", "content_hash")
    op.drop_column("skills", "unsupported_scripts")
    op.drop_column("skills", "script_runtimes")
    op.drop_column("skills", "has_script")
    op.drop_column("skills", "status")
    op.drop_column("skills", "description")
    op.drop_column("skills", "visibility")
    op.drop_column("skills", "created_by")
    op.drop_column("skills", "owner_key")
