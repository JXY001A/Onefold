"""个人知识库：页面、版本、分类、专题集、标签、导入与 RAG 关联

Revision ID: b8d9e0f1a2b3
Revises: a7c8d9e0f1a2
Create Date: 2026-12-16
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "b8d9e0f1a2b3"
down_revision: Union[str, Sequence[str], None] = "a7c8d9e0f1a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "knowledge_categories",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("parent_id", sa.String(length=36), nullable=True),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("normalized_name", sa.String(length=80), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("aliases", postgresql.JSONB(), nullable=True),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="active"),
        sa.Column("created_by", sa.String(length=16), nullable=False, server_default="user"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_categories_owner_key", "knowledge_categories", ["owner_key"])
    op.create_index(
        "uq_knowledge_categories_owner_root_name",
        "knowledge_categories",
        ["owner_key", "normalized_name"],
        unique=True,
        postgresql_where=sa.text("parent_id IS NULL"),
    )
    op.create_index(
        "uq_knowledge_categories_owner_parent_name",
        "knowledge_categories",
        ["owner_key", "parent_id", "normalized_name"],
        unique=True,
        postgresql_where=sa.text("parent_id IS NOT NULL"),
    )
    op.create_index(
        "ix_knowledge_categories_owner_parent",
        "knowledge_categories",
        ["owner_key", "parent_id", "sort_order"],
    )

    op.create_table(
        "knowledge_collections",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("description", sa.Text(), nullable=False, server_default=""),
        sa.Column("kind", sa.String(length=32), nullable=False, server_default="manual"),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_collections_owner_key", "knowledge_collections", ["owner_key"])
    op.create_index(
        "ix_knowledge_collections_owner_status",
        "knowledge_collections",
        ["owner_key", "status"],
    )

    op.create_table(
        "knowledge_collection_pages",
        sa.Column("collection_id", sa.String(length=36), primary_key=True),
        sa.Column("page_id", sa.String(length=36), primary_key=True),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_knowledge_collection_pages_page", "knowledge_collection_pages", ["page_id"]
    )

    op.create_table(
        "knowledge_tags",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("name", sa.String(length=64), nullable=False),
        sa.Column("normalized_name", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_tags_owner_key", "knowledge_tags", ["owner_key"])
    op.create_index(
        "uq_knowledge_tags_owner_name",
        "knowledge_tags",
        ["owner_key", "normalized_name"],
        unique=True,
    )

    op.create_table(
        "knowledge_pages",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("format", sa.String(length=16), nullable=False, server_default="markdown"),
        sa.Column("category_id", sa.String(length=36), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="inbox"),
        sa.Column("visibility", sa.String(length=16), nullable=False, server_default="private"),
        sa.Column("current_published_version_id", sa.String(length=36), nullable=True),
        sa.Column("pending_version_id", sa.String(length=36), nullable=True),
        sa.Column("cover_asset_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_knowledge_pages_owner_key", "knowledge_pages", ["owner_key"])
    op.create_index(
        "ix_knowledge_pages_owner_status_updated",
        "knowledge_pages",
        ["owner_key", "status", "updated_at"],
    )
    op.create_index(
        "ix_knowledge_pages_owner_category", "knowledge_pages", ["owner_key", "category_id"]
    )
    op.create_index(
        "ix_knowledge_pages_owner_updated", "knowledge_pages", ["owner_key", "updated_at"]
    )

    op.create_table(
        "knowledge_bundles",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("root_entry", sa.String(length=512), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_bundles_owner", "knowledge_bundles", ["owner_key"])

    op.create_table(
        "knowledge_bundle_files",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("bundle_id", sa.String(length=36), nullable=False),
        sa.Column("path", sa.String(length=512), nullable=False),
        sa.Column("mime", sa.String(length=128), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("storage_key", sa.String(length=512), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_bundle_files_bundle_id", "knowledge_bundle_files", ["bundle_id"])
    op.create_index(
        "uq_knowledge_bundle_files_path",
        "knowledge_bundle_files",
        ["bundle_id", "path"],
        unique=True,
    )

    op.create_table(
        "knowledge_page_versions",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("page_id", sa.String(length=36), nullable=False),
        sa.Column("version_no", sa.Integer(), nullable=False),
        sa.Column("base_version_id", sa.String(length=36), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
        sa.Column("content_type", sa.String(length=16), nullable=False, server_default="markdown"),
        sa.Column("markdown_content", sa.Text(), nullable=True),
        sa.Column("bundle_id", sa.String(length=36), nullable=True),
        sa.Column("html_entry_path", sa.String(length=512), nullable=True),
        sa.Column("meta_snapshot", postgresql.JSONB(), nullable=True),
        sa.Column("change_summary", sa.Text(), nullable=False, server_default=""),
        sa.Column("preflight_json", postgresql.JSONB(), nullable=True),
        sa.Column("created_by_type", sa.String(length=16), nullable=False, server_default="user"),
        sa.Column("source_conversation_id", sa.String(length=36), nullable=True),
        sa.Column("source_run_id", sa.String(length=36), nullable=True),
        sa.Column("source_message_id", sa.String(length=36), nullable=True),
        sa.Column("source_import_id", sa.String(length=36), nullable=True),
        sa.Column("confirmed_by", sa.String(length=80), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_page_versions_page_id", "knowledge_page_versions", ["page_id"])
    op.create_index(
        "uq_knowledge_versions_page_no",
        "knowledge_page_versions",
        ["page_id", "version_no"],
        unique=True,
    )
    op.create_index(
        "uq_knowledge_versions_one_pending",
        "knowledge_page_versions",
        ["page_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.create_index(
        "ix_knowledge_versions_page_status",
        "knowledge_page_versions",
        ["page_id", "status"],
    )

    op.create_table(
        "knowledge_page_sources",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("page_id", sa.String(length=36), nullable=False),
        sa.Column("version_id", sa.String(length=36), nullable=True),
        sa.Column("source_type", sa.String(length=24), nullable=False),
        sa.Column("source_id", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_page_sources_page", "knowledge_page_sources", ["page_id"])

    op.create_table(
        "knowledge_page_tags",
        sa.Column("page_id", sa.String(length=36), primary_key=True),
        sa.Column("tag_id", sa.String(length=36), primary_key=True),
        sa.Column("source", sa.String(length=16), nullable=False, server_default="user"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_knowledge_page_tags_tag", "knowledge_page_tags", ["tag_id"])

    op.create_table(
        "conversation_knowledge_refs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("conversation_id", sa.String(length=36), nullable=False),
        sa.Column("run_id", sa.String(length=36), nullable=True),
        sa.Column("message_id", sa.String(length=36), nullable=True),
        sa.Column("page_id", sa.String(length=36), nullable=False),
        sa.Column("version_id", sa.String(length=36), nullable=True),
        sa.Column("ref_mode", sa.String(length=16), nullable=False, server_default="reference"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_conversation_knowledge_refs_conversation",
        "conversation_knowledge_refs",
        ["conversation_id"],
    )
    op.create_index(
        "ix_conversation_knowledge_refs_page", "conversation_knowledge_refs", ["page_id"]
    )

    op.create_table(
        "knowledge_import_batches",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("owner_key", sa.String(length=80), nullable=False),
        sa.Column("kind", sa.String(length=24), nullable=False, server_default="markdown"),
        sa.Column("filename", sa.String(length=255), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="parsing"),
        sa.Column("detected_pages", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("target_collection_id", sa.String(length=36), nullable=True),
        sa.Column("payload_json", postgresql.JSONB(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_knowledge_import_batches_owner",
        "knowledge_import_batches",
        ["owner_key", "created_at"],
    )

    op.add_column(
        "documents",
        sa.Column("source_kind", sa.String(length=32), nullable=False, server_default="upload"),
    )
    op.add_column("documents", sa.Column("source_page_id", sa.String(length=36), nullable=True))
    op.add_column("documents", sa.Column("source_version_id", sa.String(length=36), nullable=True))
    op.add_column("documents", sa.Column("index_status", sa.String(length=16), nullable=True))
    op.create_index(
        "ix_documents_source_page",
        "documents",
        ["source_page_id", "source_version_id"],
    )

    op.add_column("chunks", sa.Column("page_id", sa.String(length=36), nullable=True))
    op.add_column("chunks", sa.Column("version_id", sa.String(length=36), nullable=True))
    op.add_column("chunks", sa.Column("section_anchor", sa.String(length=128), nullable=True))
    op.create_index("ix_chunks_page_version", "chunks", ["page_id", "version_id"])


def downgrade() -> None:
    op.drop_index("ix_chunks_page_version", table_name="chunks")
    op.drop_column("chunks", "section_anchor")
    op.drop_column("chunks", "version_id")
    op.drop_column("chunks", "page_id")

    op.drop_index("ix_documents_source_page", table_name="documents")
    op.drop_column("documents", "index_status")
    op.drop_column("documents", "source_version_id")
    op.drop_column("documents", "source_page_id")
    op.drop_column("documents", "source_kind")

    op.drop_index("ix_knowledge_import_batches_owner", table_name="knowledge_import_batches")
    op.drop_table("knowledge_import_batches")
    op.drop_index(
        "ix_conversation_knowledge_refs_page", table_name="conversation_knowledge_refs"
    )
    op.drop_index(
        "ix_conversation_knowledge_refs_conversation",
        table_name="conversation_knowledge_refs",
    )
    op.drop_table("conversation_knowledge_refs")
    op.drop_index("ix_knowledge_page_tags_tag", table_name="knowledge_page_tags")
    op.drop_table("knowledge_page_tags")
    op.drop_index("ix_knowledge_page_sources_page", table_name="knowledge_page_sources")
    op.drop_table("knowledge_page_sources")
    op.drop_index(
        "ix_knowledge_versions_page_status", table_name="knowledge_page_versions"
    )
    op.drop_index(
        "uq_knowledge_versions_one_pending", table_name="knowledge_page_versions"
    )
    op.drop_index("uq_knowledge_versions_page_no", table_name="knowledge_page_versions")
    op.drop_index("ix_knowledge_page_versions_page_id", table_name="knowledge_page_versions")
    op.drop_table("knowledge_page_versions")
    op.drop_index("uq_knowledge_bundle_files_path", table_name="knowledge_bundle_files")
    op.drop_index("ix_knowledge_bundle_files_bundle_id", table_name="knowledge_bundle_files")
    op.drop_table("knowledge_bundle_files")
    op.drop_index("ix_knowledge_bundles_owner", table_name="knowledge_bundles")
    op.drop_table("knowledge_bundles")
    op.drop_index("ix_knowledge_pages_owner_updated", table_name="knowledge_pages")
    op.drop_index("ix_knowledge_pages_owner_category", table_name="knowledge_pages")
    op.drop_index(
        "ix_knowledge_pages_owner_status_updated", table_name="knowledge_pages"
    )
    op.drop_index("ix_knowledge_pages_owner_key", table_name="knowledge_pages")
    op.drop_table("knowledge_pages")
    op.drop_index("uq_knowledge_tags_owner_name", table_name="knowledge_tags")
    op.drop_index("ix_knowledge_tags_owner_key", table_name="knowledge_tags")
    op.drop_table("knowledge_tags")
    op.drop_index(
        "ix_knowledge_collection_pages_page", table_name="knowledge_collection_pages"
    )
    op.drop_table("knowledge_collection_pages")
    op.drop_index(
        "ix_knowledge_collections_owner_status", table_name="knowledge_collections"
    )
    op.drop_index("ix_knowledge_collections_owner_key", table_name="knowledge_collections")
    op.drop_table("knowledge_collections")
    op.drop_index(
        "ix_knowledge_categories_owner_parent", table_name="knowledge_categories"
    )
    op.drop_index(
        "uq_knowledge_categories_owner_parent_name", table_name="knowledge_categories"
    )
    op.drop_index(
        "uq_knowledge_categories_owner_root_name", table_name="knowledge_categories"
    )
    op.drop_index("ix_knowledge_categories_owner_key", table_name="knowledge_categories")
    op.drop_table("knowledge_categories")
