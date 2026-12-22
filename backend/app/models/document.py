"""文档域：上传文件、切片、产物、解析队列与技能包。"""

from datetime import datetime

from pgvector.sqlalchemy import HALFVEC

from ..job_status import DocumentJobStatus
from .common import (
    Base,
    Boolean,
    DateTime,
    Float,
    Index,
    Integer,
    JSONB,
    Mapped,
    String,
    Text,
    mapped_column,
    now,
    sql_text,
)


class KnowledgeBase(Base):
    """知识库作用域：public（公共）或 personal（每人一个）。"""

    __tablename__ = "knowledge_bases"
    __table_args__ = (
        # 只允许一个公共库；owner_key=NULL 在普通唯一索引里不生效，必须用部分索引
        Index("uq_kb_public", "kind", unique=True,
              postgresql_where=sql_text("kind = 'public'")),
        Index("uq_kb_personal_owner", "owner_key", unique=True,
              postgresql_where=sql_text("kind = 'personal'")),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16))       # public | personal
    name: Mapped[str] = mapped_column(String(128))
    owner_key: Mapped[str | None] = mapped_column(String(80), index=True)
    status: Mapped[str] = mapped_column(String(16), default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Document(Base):
    """上传文档元信息；原始二进制放 data/uploads，不进数据库。"""

    __tablename__ = "documents"
    __table_args__ = (
        # 文档列表和检索都按 owner + kind + status 过滤
        Index("ix_documents_owner_kind_status", "owner_key", "kind", "status"),
        Index("ix_documents_kb_status", "kb_id", "status"),
        # 游客日限：按 owner / 来源 IP + 创建时间计数
        Index("ix_documents_owner_created", "owner_key", "created_at"),
        Index("ix_documents_source_created", "source_ip", "created_at"),
        # 知识页发布后作为内部 RAG 来源：按页面/版本反查影子文档
        Index("ix_documents_source_page", "source_page_id", "source_version_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    # 兼容旧数据；新逻辑统一按 owner_key 做归属
    user_id: Mapped[str | None] = mapped_column(String(36), index=True)
    # kb_id 是访问控制的真正来源；owner_key 继续作为冗余作用域键
    kb_id: Mapped[str | None] = mapped_column(String(36), index=True)
    owner_key: Mapped[str | None] = mapped_column(String(80), index=True)
    conversation_id: Mapped[str | None] = mapped_column(String(36))
    filename: Mapped[str] = mapped_column(String(255))
    path: Mapped[str] = mapped_column(String(512))
    size: Mapped[int] = mapped_column(Integer, default=0)
    mime: Mapped[str | None] = mapped_column(String(128))
    kind: Mapped[str] = mapped_column(String(16), default="temp")
    status: Mapped[str] = mapped_column(String(16), default="uploaded")
    error: Mapped[str | None] = mapped_column(Text)
    page_count: Mapped[int | None] = mapped_column(Integer)
    chunk_count: Mapped[int] = mapped_column(Integer, default=0)
    content_hash: Mapped[str | None] = mapped_column(String(64))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # 上传来源 IP：游客日限兜底，不作为归属依据
    source_ip: Mapped[str | None] = mapped_column(String(64))
    # RAG 来源类型：upload（用户上传）/ knowledge_page（知识页派生影子文档）
    source_kind: Mapped[str] = mapped_column(
        String(32), default="upload", server_default=sql_text("'upload'")
    )
    source_page_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    source_version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    index_status: Mapped[str | None] = mapped_column(String(16), nullable=True)


class Chunk(Base):
    """父子块：parent 给模型上下文，child 负责检索。"""

    __tablename__ = "chunks"
    __table_args__ = (
        Index("ix_chunks_owner_status", "owner_key", "embed_status"),
        Index("ix_chunks_document_index", "document_id", "chunk_index"),
        # 同一文档内相同内容只存一次，避免重复上传产生重复召回
        Index("uq_chunks_document_hash", "document_id", "kind", "content_hash", unique=True),
        Index("ix_chunks_page_version", "page_id", "version_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    document_id: Mapped[str] = mapped_column(String(36), index=True)
    owner_key: Mapped[str | None] = mapped_column(String(80), index=True)
    user_id: Mapped[str | None] = mapped_column(String(36), index=True)
    parent_id: Mapped[str | None] = mapped_column(String(36), index=True)
    kind: Mapped[str] = mapped_column(String(16), default="child")
    chunk_index: Mapped[int] = mapped_column(Integer, default=0)
    heading_path: Mapped[str | None] = mapped_column(Text)
    context_prefix: Mapped[str | None] = mapped_column(Text)
    text: Mapped[str] = mapped_column(Text)
    search_text: Mapped[str | None] = mapped_column(Text)
    page: Mapped[int | None] = mapped_column(Integer)
    token_count: Mapped[int | None] = mapped_column(Integer)
    content_hash: Mapped[str | None] = mapped_column(String(64))
    # 只给 child 向量；parent 不重复 embedding
    embedding: Mapped[list[float] | None] = mapped_column(HALFVEC(1024))
    embed_model: Mapped[str | None] = mapped_column(String(64))
    embed_status: Mapped[str] = mapped_column(String(16), default="pending")
    # 知识页版本的 chunk 定位（普通上传文档为 NULL）
    page_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    version_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    section_anchor: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


# 沙箱产物登记表：记录 Agent 在代码沙箱里生成、需要保留给用户预览或下载的文件（比如生成的图表 PNG、报表 CSV、PDF 等），并把文件元信息和归档路径入库。
class Artifact(Base):
    __tablename__ = "artifacts"
    __table_args__ = (Index("ix_artifacts_owner_created", "owner_key", "created_at"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    run_id: Mapped[str | None] = mapped_column(String(36), index=True)
    user_id: Mapped[str | None] = mapped_column(String(36))
    # 新产物归属；旧行可能为空
    owner_key: Mapped[str | None] = mapped_column(String(80), index=True)
    conversation_id: Mapped[str | None] = mapped_column(String(36), index=True)
    filename: Mapped[str | None] = mapped_column(String(255))
    mime: Mapped[str | None] = mapped_column(String(128))
    sha256: Mapped[str | None] = mapped_column(String(64), index=True)
    path: Mapped[str] = mapped_column(String(512))
    size: Mapped[int] = mapped_column(Integer, default=0)
    kind: Mapped[str | None] = mapped_column(String(32))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Attachment(Base):
    """会话附件：上传暂存、后台解析状态与 workspace 绑定。"""

    __tablename__ = "attachments"
    __table_args__ = (
        Index("ix_attachments_owner_created", "owner_key", "created_at"),
        Index("ix_attachments_conversation", "conversation_id"),
        Index("ix_attachments_run", "run_id"),
        Index("ix_attachments_status_lease", "parse_status", "lease_until"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    conversation_id: Mapped[str | None] = mapped_column(String(36))
    run_id: Mapped[str | None] = mapped_column(String(36))
    filename: Mapped[str] = mapped_column(String(255))
    mime: Mapped[str | None] = mapped_column(String(128))
    size: Mapped[int] = mapped_column(Integer, default=0)
    sha256: Mapped[str | None] = mapped_column(String(64), index=True)
    # 暂存文件路径（解析 worker 读取）；绑定会话后复制到 workspace_path
    path: Mapped[str] = mapped_column(String(512))
    workspace_path: Mapped[str | None] = mapped_column(String(512))
    kind: Mapped[str] = mapped_column(String(16), default="file")
    parse_status: Mapped[str] = mapped_column(String(16), default="uploaded")
    parse_source: Mapped[str | None] = mapped_column(String(32))
    extracted_text: Mapped[str | None] = mapped_column(Text)
    vision_summary: Mapped[str | None] = mapped_column(Text)
    parse_error: Mapped[str | None] = mapped_column(Text)
    meta_json: Mapped[dict | None] = mapped_column(JSONB)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    worker_id: Mapped[str | None] = mapped_column(String(64))
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Skill(Base):
    """Skill 包：个人可见或公共可见；正文和脚本都在磁盘目录里。"""

    __tablename__ = "skills"
    __table_args__ = (
        Index(
            "uq_skill_public_name",
            "name",
            unique=True,
            postgresql_where=sql_text("visibility = 'public' AND status = 'active'"),
        ),
        Index(
            "uq_skill_personal_name",
            "owner_key",
            "name",
            unique=True,
            postgresql_where=sql_text("visibility = 'personal' AND status = 'active'"),
        ),
        Index("ix_skills_visibility_status", "visibility", "status", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    # 个人 Skill 的 owner；公共 Skill 为空
    owner_key: Mapped[str | None] = mapped_column(String(80), index=True)
    # 公共 Skill 的发布管理员；个人 Skill 与 owner 相同
    created_by: Mapped[str | None] = mapped_column(String(80), index=True)
    name: Mapped[str] = mapped_column(String(64))
    version: Mapped[str | None] = mapped_column(String(32))
    # 包目录：data/skills/<id>/SKILL.md
    path: Mapped[str] = mapped_column(String(512))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    visibility: Mapped[str] = mapped_column(String(16), default="personal")
    description: Mapped[str] = mapped_column(Text, default="")
    # 面向选择弹窗的一句话中文简介；可为空，前端会退回截断 description
    summary: Mapped[str | None] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(16), default="active")
    has_script: Mapped[bool] = mapped_column(Boolean, default=False)
    script_runtimes: Mapped[list | None] = mapped_column(JSONB, default=list)
    unsupported_scripts: Mapped[int] = mapped_column(Integer, default=0)
    content_hash: Mapped[str | None] = mapped_column(String(64))
    size: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class DocumentJob(Base):
    """文档解析/嵌入任务队列，由 index-worker 处理。"""

    __tablename__ = "document_jobs"
    __table_args__ = (
        Index("ix_document_jobs_status_created", "status", "created_at"),
        # worker 抢占：pending + 到点 + 最早创建
        Index("ix_document_jobs_claim", "status", "run_after", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    document_id: Mapped[str] = mapped_column(String(36), index=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    status: Mapped[str] = mapped_column(String(16), default=DocumentJobStatus.PENDING.value)
    stage: Mapped[str | None] = mapped_column(String(16))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text)
    run_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))