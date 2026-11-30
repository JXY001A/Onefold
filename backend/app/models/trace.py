"""运行轨迹：一次 Run 内的步骤级证据，供 Lab/Diff 读取。"""

from datetime import datetime

from .common import (
    Base,
    DateTime,
    Float,
    Index,
    Integer,
    Mapped,
    String,
    Text,
    mapped_column,
    now,
)


class Trace(Base):
    __tablename__ = "traces"
    __table_args__ = (Index("ix_traces_run_step", "run_id", "step"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    run_id: Mapped[str] = mapped_column(String(36))
    step: Mapped[int] = mapped_column(Integer, default=0)
    # context / retrieval / model / tool / citation / fallback
    kind: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(64))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    elapsed_ms: Mapped[int] = mapped_column(Integer, default=0)
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    cost: Mapped[float | None] = mapped_column(Float)
    error: Mapped[str | None] = mapped_column(Text)
    visibility: Mapped[str] = mapped_column(String(16), default="owner")
    # 只存结构化摘要；prompt、网页正文、记忆正文一律不入库
    meta_json: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
