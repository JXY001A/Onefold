"""会话列表与历史消息查询。

两个接口都按「当前身份（登录用户 / 访客）」过滤，越权一律当作不存在处理。
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.db import SessionLocal
from app.models import Conversation
from app.services.history import (
    conversation_owned_by,
    delete_conversation,
    list_conversations,
    load_conversation_messages,
)
from app.services.chat_suggestions import generate_suggestions
from app.services.skills import (
    SkillStoreError,
    enabled_visible,
    list_selected,
    reconcile,
    serialize_skill,
    sync_selection,
)
from ..core.deps import Principal, current_principal

router = APIRouter()

# 默认只回看最近 20 天（与访客 30 天滑动有效期配套）
DEFAULT_DAYS = 20


@router.get("/conversations")
def conversation_list(
    days: int = DEFAULT_DAYS,
    limit: int = 100,
    principal: Principal = Depends(current_principal),
):
    """近 days 天内有过活动的会话，按活跃时间倒序。"""
    days = max(1, min(days, 365))
    limit = max(1, min(limit, 200))
    return list_conversations(principal.owner_key, days=days, limit=limit)


@router.get("/suggestions")
async def chat_suggestions(principal: Principal = Depends(current_principal)):
    """新会话空态推荐问题：模型基于个人活动生成，失败时回退系统能力/规则结果。"""
    return await generate_suggestions(principal.owner_key)


@router.get("/conversations/{conversation_id}/messages")
def conversation_messages(
    conversation_id: str,
    limit: int = 1000,
    principal: Principal = Depends(current_principal),
):
    """会话内消息（按时间正序）。

    不存在与无权统一返回 404，避免泄露「该会话是否存在」；
    写接口 /api/chat 仍用 403，因为那是「明确知道了别人的 ID 还去写」。
    """
    if not conversation_owned_by(conversation_id, principal.owner_key):
        raise HTTPException(404, "会话不存在")
    limit = max(1, min(limit, 5000))
    return load_conversation_messages(conversation_id, limit=limit)

@router.delete("/conversations/{conversation_id}")
def conversation_delete(
    conversation_id: str,
    principal: Principal = Depends(current_principal),
):
    """删除会话及其消息、快照、附件、临时文档和工作区文件。"""
    try:
        deleted = delete_conversation(principal.owner_key, conversation_id)
    except RuntimeError as exc:
        if str(exc) == "running":
            raise HTTPException(409, "会话正在运行中，请先停止当前轮次后再删除") from exc
        raise
    if not deleted:
        raise HTTPException(404, "会话不存在")
    return {"ok": True, "conversation_id": conversation_id}


class SkillSelectionIn(BaseModel):
    skill_ids: list[str]


@router.get("/conversations/{conversation_id}/skills")
def conversation_skills(
    conversation_id: str,
    principal: Principal = Depends(current_principal),
):
    if not conversation_owned_by(conversation_id, principal.owner_key):
        raise HTTPException(404, "会话不存在")
    reconcile(conversation_id, principal.owner_key)
    selected = list_selected(conversation_id, principal.owner_key)
    with SessionLocal() as db:
        conv = db.get(Conversation, conversation_id)
        available = enabled_visible(db, principal.owner_key)
        initialized = bool(conv and conv.skills_initialized)
    return {
        "initialized": initialized,
        "selected": [serialize_skill(skill, principal) for skill in selected],
        "available": [serialize_skill(skill, principal) for skill in available],
        "default_ids": [],
    }


@router.put("/conversations/{conversation_id}/skills")
def update_conversation_skills(
    conversation_id: str,
    body: SkillSelectionIn,
    principal: Principal = Depends(current_principal),
):
    if not conversation_owned_by(conversation_id, principal.owner_key):
        raise HTTPException(404, "会话不存在")
    try:
        sync_selection(conversation_id, principal.owner_key, body.skill_ids)
    except SkillStoreError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    selected = list_selected(conversation_id, principal.owner_key)
    return {"selected": [serialize_skill(skill, principal) for skill in selected]}
