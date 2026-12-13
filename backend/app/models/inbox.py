"""通用消息盒子：按 owner_key 隔离，read_at 是未读唯一真源。"""

from datetime import datetime

from sqlalchemy import BigInteger, Identity

from .common import (
    JSONB,
    Base,
    DateTime,
    Index,
    Mapped,
    String,
    Text,
    mapped_column,
    now,
    sql_text,
)


class InboxMessage(Base):
    __tablename__ = "inbox_messages"
    __table_args__ = (
        Index(
            "uq_inbox_dedupe",
            "owner_key",
            "dedupe_key",
            unique=True,
            postgresql_where=sql_text("dedupe_key IS NOT NULL"),
        ),
        Index("ix_inbox_owner_seq", "owner_key", "seq"),
        Index("ix_inbox_owner_created", "owner_key", "created_at"),
        Index(
            "ix_inbox_unread",
            "owner_key",
            postgresql_where=sql_text("read_at IS NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    owner_kind: Mapped[str] = mapped_column(String(8))
    type: Mapped[str] = mapped_column(String(48))
    title: Mapped[str] = mapped_column(String(128))
    body: Mapped[str] = mapped_column(Text)
    payload: Mapped[dict | None] = mapped_column(JSONB)
    dedupe_key: Mapped[str | None] = mapped_column(String(128))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    seq: Mapped[int] = mapped_column(BigInteger, Identity(), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
