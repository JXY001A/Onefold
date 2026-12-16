"""知识库待确认操作 API：会话流确认/取消。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.capabilities import Capability, has_capability
from app.db import get_db
from app.services.knowledge import actions as action_service
from ..core.deps import Principal, current_principal

router = APIRouter()
PUBLIC_ACTION_TYPES = {"publish_public_page", "unpublish_public_page"}


class ReviseIn(BaseModel):
    feedback: str


@router.get("/actions/{action_id}")
def get_action(
    action_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    action = action_service.get_action(db, principal.owner_key, action_id)
    return action_service.serialize_action(action)


@router.post("/actions/{action_id}/confirm")
def confirm_action(
    action_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    action = action_service.get_action(db, principal.owner_key, action_id)
    if action.action_type in PUBLIC_ACTION_TYPES and not has_capability(
        principal, Capability.KNOWLEDGE_PUBLIC_MANAGE
    ):
        raise HTTPException(403, "公共知识库操作仅允许管理员确认")
    action = action_service.confirm_action(db, principal.owner_key, action_id)
    return action_service.serialize_action(action)


@router.post("/actions/{action_id}/cancel")
def cancel_action(
    action_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    action = action_service.cancel_action(db, principal.owner_key, action_id)
    return action_service.serialize_action(action)


@router.post("/actions/{action_id}/revise")
def revise_action(
    action_id: str,
    body: ReviseIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    action = action_service.revise_action(db, principal.owner_key, action_id, body.feedback)
    return action_service.serialize_action(action)
