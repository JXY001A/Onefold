"""会话 Skill 选择、冻结快照与尾部变更。"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import delete, select, update

from ...db import SessionLocal
from ...models import (
    Conversation,
    ConversationSkill,
    ConversationSkillChange,
    now,
)
from . import skill_store
from .skill_store import SkillStoreError

def _conversation(db, conversation_id: str, owner_key: str) -> Conversation:
    conv = db.get(Conversation, conversation_id)
    if conv is None or conv.owner_key != owner_key:
        raise SkillStoreError("会话不存在", 404)
    return conv

def _available(db, owner_key: str) -> dict[str, object]:
    return {skill.id: skill for skill in skill_store.enabled_visible(db, owner_key)}

def _selected_rows(db, conversation_id: str) -> list[ConversationSkill]:
    return list(
        db.execute(
            select(ConversationSkill).where(
                ConversationSkill.conversation_id == conversation_id
            )
        ).scalars()
    )

def selected_skills(db, conversation_id: str, owner_key: str):
    available = _available(db, owner_key)
    rows = [
        available[row.skill_id]
        for row in _selected_rows(db, conversation_id)
        if row.skill_id in available
    ]
    return sorted(rows, key=lambda skill: skill.name)

def _set_selection(db, conversation_id: str, owner_key: str, skill_ids: list[str]) -> None:
    db.execute(
        delete(ConversationSkill).where(
            ConversationSkill.conversation_id == conversation_id
        )
    )
    for skill_id in skill_ids:
        db.add(
            ConversationSkill(
                conversation_id=conversation_id,
                skill_id=skill_id,
                owner_key=owner_key,
                selected_at=now(),
            )
        )

def initialize(conversation_id: str, owner_key: str, explicit_ids: list[str] | None) -> None:
    with SessionLocal() as db:
        conv = _conversation(db, conversation_id, owner_key)
        if conv.skills_initialized:
            return
        available = _available(db, owner_key)
        # 默认不强制选择；Skill header 仍会作为目录注入，由模型按意图匹配。
        ids = [] if explicit_ids is None else list(dict.fromkeys(explicit_ids))
        bad = [skill_id for skill_id in ids if skill_id not in available]
        if bad:
            raise SkillStoreError("存在不可用或无权访问的 Skill", 400)
        _set_selection(db, conversation_id, owner_key, ids)
        conv.skills_initialized = True
        db.commit()

def sync_selection(conversation_id: str, owner_key: str, skill_ids: list[str]) -> dict:
    with SessionLocal() as db:
        conv = _conversation(db, conversation_id, owner_key)
        available = _available(db, owner_key)
        ids = list(dict.fromkeys(skill_ids))
        bad = [skill_id for skill_id in ids if skill_id not in available]
        if bad:
            raise SkillStoreError("存在不可用或无权访问的 Skill", 400)
        current = {row.skill_id for row in _selected_rows(db, conversation_id)}
        next_ids = set(ids)
        added = next_ids - current
        removed = current - next_ids
        _set_selection(db, conversation_id, owner_key, ids)
        conv.skills_initialized = True
        if conv.skills_snapshot_at is not None:
            _record_changes(db, conversation_id, owner_key, added, removed, available)
        db.commit()
        return {"selected": ids, "added": sorted(added), "removed": sorted(removed)}

def reconcile(conversation_id: str, owner_key: str) -> None:
    with SessionLocal() as db:
        conv = _conversation(db, conversation_id, owner_key)
        available = _available(db, owner_key)
        rows = _selected_rows(db, conversation_id)
        stale = [row.skill_id for row in rows if row.skill_id not in available]
        if not stale:
            return
        db.execute(
            delete(ConversationSkill).where(
                ConversationSkill.conversation_id == conversation_id,
                ConversationSkill.skill_id.in_(stale),
            )
        )
        if conv.skills_snapshot_at is not None:
            _record_changes(db, conversation_id, owner_key, set(), set(stale), available)
        db.commit()

def _record_changes(
    db,
    conversation_id: str,
    owner_key: str,
    added: set[str],
    removed: set[str],
    available: dict[str, object],
) -> None:
    for skill_id in sorted(added):
        skill = available[skill_id]
        db.add(
            ConversationSkillChange(
                id=str(uuid4()),
                owner_key=owner_key,
                conversation_id=conversation_id,
                skill_id=skill_id,
                action="add",
                name=skill.name,
                summary=(
                    f"用户手动指定使用 Skill：{skill.name}（{'个人' if skill.visibility == 'personal' else '公共'}）；"
                    f"说明：{skill.description}；文件：/skills/{skill.id}/SKILL.md"
                ),
                created_at=now(),
            )
        )
    for skill_id in sorted(removed):
        name = _removed_name(db, skill_id)
        db.add(
            ConversationSkillChange(
                id=str(uuid4()),
                owner_key=owner_key,
                conversation_id=conversation_id,
                skill_id=skill_id,
                action="remove",
                name=name,
                summary=f"用户取消手动指定 Skill：{name}；此前关于它的说明失效，不要再使用。",
                created_at=now(),
            )
        )

def _removed_name(db, skill_id: str) -> str:
    from ...models import Skill

    row = db.get(Skill, skill_id)
    return row.name if row else skill_id[:8]

def snapshot(conversation_id: str, owner_key: str) -> tuple[str, list[str]]:
    """渲染加载目录 + 手动指定；返回文本和可用于文件访问的 available IDs。"""
    with SessionLocal() as db:
        conv = _conversation(db, conversation_id, owner_key)
        if not conv.skills_initialized:
            conv.skills_initialized = True
            db.commit()
            db.refresh(conv)
        available = _available(db, owner_key)
        items = conv.skills_snapshot
        if conv.skills_snapshot_at is None:
            manual = selected_skills(db, conversation_id, owner_key)
            items = [skill_store.header(skill) for skill in available.values()]
            items.append({
                "__skill_forced__": [
                    {"id": skill.id, "name": skill.name} for skill in manual
                ]
            })
            result = db.execute(
                update(Conversation)
                .where(
                    Conversation.id == conversation_id,
                    Conversation.skills_snapshot_at.is_(None),
                )
                .values(skills_snapshot=items, skills_snapshot_at=now())
            )
            db.commit()
            if not result.rowcount:
                db.expire(conv)
                items = conv.skills_snapshot or []
        return (
            skill_store.render_header_items(list(items or [])),
            list(available),
        )


def list_selected(conversation_id: str, owner_key: str):
    with SessionLocal() as db:
        _conversation(db, conversation_id, owner_key)
        return selected_skills(db, conversation_id, owner_key)

