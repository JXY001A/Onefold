"""Run 快照、任务指纹与配额来源

Revision ID: c7d8e9f0a1b2
Revises: 0a1b2c3d4e5f
Create Date: 2026-11-29

本次只加列/索引，并回填 runs.owner_key；不改旧列、不删数据。
旧 Run 的 task_hash/spec_json 保持 NULL，读取端按“早期运行未记录”降级。
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c7d8e9f0a1b2"
down_revision: Union[str, Sequence[str], None] = "0a1b2c3d4e5f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 运行快照：owner_key 从 conversations 冗余，避免配额与 Diff 跨表 join
    op.add_column("runs", sa.Column("owner_key", sa.String(length=80), nullable=True))
    op.add_column("runs", sa.Column("task_hash", sa.String(length=64), nullable=True))
    op.add_column("runs", sa.Column("spec_preset", sa.String(length=32), nullable=True))
    op.add_column("runs", sa.Column("spec_json", sa.Text(), nullable=True))
    op.add_column("runs", sa.Column("pricing_version", sa.String(length=32), nullable=True))
    op.create_index(
        "ix_runs_owner_task_started",
        "runs",
        ["owner_key", "task_hash", "started_at"],
        unique=False,
    )
    op.create_index("ix_runs_started_at", "runs", ["started_at"], unique=False)

    # 注册 IP 日限需要记录来源 IP；旧账号保持 NULL
    op.add_column("users", sa.Column("created_ip", sa.String(length=64), nullable=True))
    op.create_index(
        "ix_users_created_ip",
        "users",
        ["created_ip", "created_at"],
        unique=False,
    )

    # 游客上传 IP 兜底；旧文档保持 NULL
    op.add_column("documents", sa.Column("source_ip", sa.String(length=64), nullable=True))
    op.create_index(
        "ix_documents_owner_created",
        "documents",
        ["owner_key", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_documents_source_created",
        "documents",
        ["source_ip", "created_at"],
        unique=False,
    )

    # 旧 Run 能回填就回填；没有会话的孤立行保持 NULL，读取端必须降级
    op.execute(
        """
        UPDATE runs r
        SET owner_key = c.owner_key
        FROM conversations c
        WHERE r.conversation_id = c.id
          AND r.owner_key IS NULL
        """
    )
    op.execute(
        """
        UPDATE runs
        SET owner_key = 'user:' || user_id
        WHERE owner_key IS NULL
          AND user_id IS NOT NULL
        """
    )


def downgrade() -> None:
    op.drop_index("ix_documents_source_created", table_name="documents")
    op.drop_index("ix_documents_owner_created", table_name="documents")
    op.drop_column("documents", "source_ip")

    op.drop_index("ix_users_created_ip", table_name="users")
    op.drop_column("users", "created_ip")

    op.drop_index("ix_runs_started_at", table_name="runs")
    op.drop_index("ix_runs_owner_task_started", table_name="runs")
    op.drop_column("runs", "pricing_version")
    op.drop_column("runs", "spec_json")
    op.drop_column("runs", "spec_preset")
    op.drop_column("runs", "task_hash")
    op.drop_column("runs", "owner_key")
