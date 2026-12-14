"""会话 Skill 增量台账：尾部备注文本与游标。"""

from sqlalchemy import delete, func, select, update

from ...config import settings

from ...db import SessionLocal
from ...models import Conversation, ConversationSkillChange


def pending(conversation_id: str, owner_key: str) -> tuple[str, int]:
    limit = settings.skills_delta_max_items
    char_limit = settings.skills_delta_max_chars
    with SessionLocal() as db:
        conv = db.get(Conversation, conversation_id)
        if conv is None or conv.owner_key != owner_key:
            return "", 0
        after = int(conv.skill_changes_seen_seq or 0)
        rows = list(
            db.execute(
                select(ConversationSkillChange)
                .where(
                    ConversationSkillChange.conversation_id == conversation_id,
                    ConversationSkillChange.owner_key == owner_key,
                    ConversationSkillChange.seq > after,
                )
                .order_by(ConversationSkillChange.seq.desc())
                .limit(100)
            ).scalars()
        )
        if not rows:
            return "", after
        highest = int(rows[0].seq)
        total = int(
            db.scalar(
                select(func.count(ConversationSkillChange.id)).where(
                    ConversationSkillChange.conversation_id == conversation_id,
                    ConversationSkillChange.owner_key == owner_key,
                    ConversationSkillChange.seq > after,
                )
            )
            or 0
        )
        selected = list(reversed(rows[:limit]))
        lines = [row.summary for row in selected if row.summary]
        while len(lines) > 1 and sum(len(line) + 1 for line in lines) > char_limit:
            lines.pop(0)
        omitted = max(0, total - len(lines))
        if omitted:
            lines.insert(0, f"（另有 {omitted} 条较早 Skill 变更未展示）")
        return "\n".join(lines), highest


def advance(conversation_id: str, owner_key: str, seq: int) -> None:
    if seq <= 0:
        return
    with SessionLocal() as db:
        db.execute(
            update(Conversation)
            .where(
                Conversation.id == conversation_id,
                Conversation.owner_key == owner_key,
                Conversation.skill_changes_seen_seq < seq,
            )
            .values(skill_changes_seen_seq=seq)
        )
        db.commit()


def purge_old(days: int | None = None) -> int:
    from datetime import datetime, timedelta, timezone

    cutoff = datetime.now(timezone.utc) - timedelta(days=days or settings.skills_delta_retention_days)
    with SessionLocal() as db:
        result = db.execute(
            delete(ConversationSkillChange).where(
                ConversationSkillChange.created_at < cutoff
            )
        )
        db.commit()
        return int(result.rowcount or 0)
