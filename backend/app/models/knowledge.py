"""个人知识库域：页面、版本、分类、专题集、标签、来源与资源包。

知识页（Page）是稳定身份；版本（Version）是不可变内容快照。
线上阅读与 RAG 只认 current_published_version_id，pending 只用于预览与确认。
"""

from datetime import datetime

from .common import (
    Base,
    JSONB,
    DateTime,
    Index,
    Integer,
    Mapped,
    String,
    Text,
    mapped_column,
    now,
    sql_text,
)
from ..knowledge_status import (
    CreatorType,
    ImportStatus,
    PageFormat,
    PageStatus,
    VersionStatus,
    Visibility,
)


class KnowledgeCategory(Base):
    __tablename__ = "knowledge_categories"
    __table_args__ = (
        Index(
            "uq_knowledge_categories_owner_root_name",
            "owner_key",
            "normalized_name",
            unique=True,
            postgresql_where=sql_text("parent_id IS NULL"),
        ),
        Index(
            "uq_knowledge_categories_owner_parent_name",
            "owner_key",
            "parent_id",
            "normalized_name",
            unique=True,
            postgresql_where=sql_text("parent_id IS NOT NULL"),
        ),
        Index("ix_knowledge_categories_owner_parent", "owner_key", "parent_id", "sort_order"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    parent_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    name: Mapped[str] = mapped_column(String(80))
    normalized_name: Mapped[str] = mapped_column(String(80))
    description: Mapped[str] = mapped_column(Text, default="")
    aliases: Mapped[list | None] = mapped_column(JSONB, default=list)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="active")
    created_by: Mapped[str] = mapped_column(String(16), default="user")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeCollection(Base):
    __tablename__ = "knowledge_collections"
    __table_args__ = (Index("ix_knowledge_collections_owner_status", "owner_key", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    title: Mapped[str] = mapped_column(String(128))
    description: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(32), default="manual")
    status: Mapped[str] = mapped_column(String(16), default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeCollectionPage(Base):
    __tablename__ = "knowledge_collection_pages"
    __table_args__ = (Index("ix_knowledge_collection_pages_page", "page_id"),)

    collection_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    page_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeTag(Base):
    __tablename__ = "knowledge_tags"
    __table_args__ = (
        Index("uq_knowledge_tags_owner_name", "owner_key", "normalized_name", unique=True),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    name: Mapped[str] = mapped_column(String(64))
    normalized_name: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgePageTag(Base):
    __tablename__ = "knowledge_page_tags"
    __table_args__ = (Index("ix_knowledge_page_tags_tag", "tag_id"),)

    page_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    tag_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    source: Mapped[str] = mapped_column(String(16), default="user")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgePage(Base):
    __tablename__ = "knowledge_pages"
    __table_args__ = (
        Index("ix_knowledge_pages_owner_status_updated", "owner_key", "status", "updated_at"),
        Index("ix_knowledge_pages_owner_category", "owner_key", "category_id"),
        Index("ix_knowledge_pages_owner_updated", "owner_key", "updated_at"),
        # 公共副本反查来源页；同一来源页只允许存在一个活跃公共副本
        Index("ix_knowledge_pages_source_page", "source_page_id"),
        Index(
            "uq_knowledge_pages_public_source_active",
            "source_page_id",
            unique=True,
            postgresql_where=sql_text(
                "owner_key = 'public' AND source_page_id IS NOT NULL AND status <> 'archived'"
            ),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    title: Mapped[str] = mapped_column(String(255))
    summary: Mapped[str] = mapped_column(Text, default="")
    format: Mapped[str] = mapped_column(String(16), default=PageFormat.MARKDOWN.value)
    category_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default=PageStatus.INBOX.value)
    visibility: Mapped[str] = mapped_column(String(16), default=Visibility.PRIVATE.value)
    current_published_version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    pending_version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    cover_asset_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    # 公共副本来源：仅 owner_key='public' 的副本使用；个人页保持 NULL
    source_page_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    published_by: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class KnowledgePageVersion(Base):
    __tablename__ = "knowledge_page_versions"
    __table_args__ = (
        Index("uq_knowledge_versions_page_no", "page_id", "version_no", unique=True),
        Index(
            "uq_knowledge_versions_one_pending",
            "page_id",
            unique=True,
            postgresql_where=sql_text("status = 'pending'"),
        ),
        Index("ix_knowledge_versions_page_status", "page_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    page_id: Mapped[str] = mapped_column(String(36), index=True)
    version_no: Mapped[int] = mapped_column(Integer)
    base_version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default=VersionStatus.PENDING.value)
    content_type: Mapped[str] = mapped_column(String(16), default=PageFormat.MARKDOWN.value)
    markdown_content: Mapped[str | None] = mapped_column(Text, nullable=True)
    bundle_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    html_entry_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    meta_snapshot: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    change_summary: Mapped[str] = mapped_column(Text, default="")
    preflight_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_by_type: Mapped[str] = mapped_column(String(16), default=CreatorType.USER.value)
    source_conversation_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_run_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_message_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_import_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    confirmed_by: Mapped[str | None] = mapped_column(String(80), nullable=True)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeShare(Base):
    """知识页固定分享链接：仅指向正式发布的当前版本，一个页面复用同一个 token。"""

    __tablename__ = "knowledge_shares"
    __table_args__ = (Index("uq_knowledge_shares_page", "page_id", unique=True),)

    token: Mapped[str] = mapped_column(String(64), primary_key=True)
    page_id: Mapped[str] = mapped_column(String(36))
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeBundle(Base):
    __tablename__ = "knowledge_bundles"
    __table_args__ = (Index("ix_knowledge_bundles_owner", "owner_key"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80))
    root_entry: Mapped[str | None] = mapped_column(String(512), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeBundleFile(Base):
    __tablename__ = "knowledge_bundle_files"
    __table_args__ = (
        Index("uq_knowledge_bundle_files_path", "bundle_id", "path", unique=True),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    bundle_id: Mapped[str] = mapped_column(String(36), index=True)
    path: Mapped[str] = mapped_column(String(512))
    mime: Mapped[str] = mapped_column(String(128), default="application/octet-stream")
    size: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[str] = mapped_column(String(64))
    storage_key: Mapped[str] = mapped_column(String(512))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgePageSource(Base):
    __tablename__ = "knowledge_page_sources"
    __table_args__ = (Index("ix_knowledge_page_sources_page", "page_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    page_id: Mapped[str] = mapped_column(String(36))
    version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_type: Mapped[str] = mapped_column(String(24))
    source_id: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class ConversationKnowledgeRef(Base):
    __tablename__ = "conversation_knowledge_refs"
    __table_args__ = (
        Index("ix_conversation_knowledge_refs_conversation", "conversation_id"),
        Index("ix_conversation_knowledge_refs_page", "page_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    conversation_id: Mapped[str] = mapped_column(String(36))
    run_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    message_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    page_id: Mapped[str] = mapped_column(String(36))
    version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    ref_mode: Mapped[str] = mapped_column(String(16), default="reference")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeImportBatch(Base):
    __tablename__ = "knowledge_import_batches"
    __table_args__ = (Index("ix_knowledge_import_batches_owner", "owner_key", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(24), default="markdown")
    filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default=ImportStatus.PARSING.value)
    detected_pages: Mapped[int] = mapped_column(Integer, default=0)
    target_collection_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class KnowledgeAction(Base):
    """会话流中待用户确认的知识库操作。

    Agent 只创建待确认记录，不直接执行高风险动作；用户在会话中点击确认后
    由 actions 服务校验归属并执行，结果回写到 result_json 与工具审计。
    """

    __tablename__ = "knowledge_actions"
    __table_args__ = (
        Index("ix_knowledge_actions_owner_status", "owner_key", "status"),
        Index("ix_knowledge_actions_conversation", "conversation_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80))
    conversation_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    run_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    action_type: Mapped[str] = mapped_column(String(32))
    payload_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default="pending")
    result_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    executed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
