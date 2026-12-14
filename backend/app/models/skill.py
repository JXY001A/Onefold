"""Skill 会话选择与增量台账。"""

from datetime import datetime

from sqlalchemy import BigInteger, Identity

from .common import Base, DateTime, Index, Mapped, String, Text, mapped_column, now


class ConversationSkill(Base):
    """当前会话选中的 Skill；live 集合用于文件/脚本权限校验。"""

    __tablename__ = "conversation_skills"
    __table_args__ = (Index("ix_conversation_skills_owner", "owner_key", "conversation_id"),)

    conversation_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    skill_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    selected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class ConversationSkillChange(Base):
    """会话内 Skill 增删台账：只影响尾部备注，不改首轮快照。"""

    __tablename__ = "conversation_skill_changes"
    __table_args__ = (
        Index("ix_conversation_skill_changes_conv_seq", "conversation_id", "seq"),
        Index("ix_conversation_skill_changes_owner_created", "owner_key", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_key: Mapped[str] = mapped_column(String(80), index=True)
    conversation_id: Mapped[str] = mapped_column(String(36), index=True)
    skill_id: Mapped[str] = mapped_column(String(36))
    action: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(64))
    summary: Mapped[str] = mapped_column(Text)
    seq: Mapped[int] = mapped_column(BigInteger, Identity(), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
