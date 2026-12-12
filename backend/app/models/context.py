"""上下文洞察快照：按 Run + step 保存一次模型请求的结构。"""

from datetime import datetime

from .common import (
    Base,
    Boolean,
    DateTime,
    Index,
    Integer,
    JSONB,
    Mapped,
    String,
    mapped_column,
    now,
)


class ContextSnapshot(Base):
    """正文只存预览；展开时按 source 回源，源删除时降级预览。"""

    __tablename__ = "context_snapshots"
    __table_args__ = (
        Index("uq_context_snapshots_run_step", "run_id", "step_no", unique=True),
        Index("ix_context_snapshots_conversation", "conversation_id", "created_at"),
        Index("ix_context_snapshots_created", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    run_id: Mapped[str] = mapped_column(String(36), index=True)
    conversation_id: Mapped[str] = mapped_column(String(36))
    owner_key: Mapped[str] = mapped_column(String(80))
    turn_no: Mapped[int] = mapped_column(Integer)
    step_no: Mapped[int] = mapped_column(Integer)
    model: Mapped[str] = mapped_column(String(64))
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    cache_hit_tokens: Mapped[int | None] = mapped_column(Integer)
    cache_miss_tokens: Mapped[int | None] = mapped_column(Integer)
    estimated: Mapped[bool] = mapped_column(Boolean, default=False)
    payload_version: Mapped[int] = mapped_column(Integer, default=1)
    payload_json: Mapped[dict] = mapped_column(JSONB)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    truncated: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
