"""公共知识页副本：来源关联与隔离清理

Revision ID: e6f7a8b9c0d1
Revises: d4a5b6c7e8f9
Create Date: 2026-12-17
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "e6f7a8b9c0d1"
down_revision: Union[str, Sequence[str], None] = "d4a5b6c7e8f9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("knowledge_pages", sa.Column("source_page_id", sa.String(length=36), nullable=True))
    op.add_column("knowledge_pages", sa.Column("source_version_id", sa.String(length=36), nullable=True))
    op.add_column("knowledge_pages", sa.Column("published_by", sa.String(length=80), nullable=True))
    op.create_index("ix_knowledge_pages_source_page", "knowledge_pages", ["source_page_id"])
    op.create_index(
        "uq_knowledge_pages_public_source_active",
        "knowledge_pages",
        ["source_page_id"],
        unique=True,
        postgresql_where=sa.text(
            "owner_key = 'public' AND source_page_id IS NOT NULL AND status <> 'archived'"
        ),
    )

    # 历史个人页 visibility=public 是未闭环的旧状态：统一收回 private，
    # 并归档此前写入 public 知识库的个人知识页影子文档，防止内容混入公共检索。
    op.execute(
        """
        UPDATE knowledge_pages
        SET visibility = 'private'
        WHERE owner_key <> 'public' AND visibility = 'public'
        """
    )
    op.execute(
        """
        DELETE FROM chunks
        WHERE document_id IN (
            SELECT d.id
            FROM documents d
            JOIN knowledge_pages p ON p.id = d.source_page_id
            WHERE d.source_kind = 'knowledge_page'
              AND d.kb_id = 'public'
              AND p.owner_key <> 'public'
        )
        """
    )
    op.execute(
        """
        UPDATE documents d
        SET status = 'archived', index_status = 'skipped', chunk_count = 0
        FROM knowledge_pages p
        WHERE d.source_kind = 'knowledge_page'
          AND d.source_page_id = p.id
          AND d.kb_id = 'public'
          AND p.owner_key <> 'public'
          AND d.status <> 'archived'
        """
    )
    op.execute(
        """
        DELETE FROM document_jobs
        WHERE document_id IN (
            SELECT d.id
            FROM documents d
            JOIN knowledge_pages p ON p.id = d.source_page_id
            WHERE d.source_kind = 'knowledge_page'
              AND d.kb_id = 'public'
              AND p.owner_key <> 'public'
              AND d.status = 'archived'
        )
        """
    )


def downgrade() -> None:
    op.drop_index("uq_knowledge_pages_public_source_active", table_name="knowledge_pages")
    op.drop_index("ix_knowledge_pages_source_page", table_name="knowledge_pages")
    op.drop_column("knowledge_pages", "published_by")
    op.drop_column("knowledge_pages", "source_version_id")
    op.drop_column("knowledge_pages", "source_page_id")
