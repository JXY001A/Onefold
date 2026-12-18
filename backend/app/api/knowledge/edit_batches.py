"""知识页批量修改：批次查询、批量发布与批量放弃。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.knowledge import edit_batches as batch_service
from ..core.deps import Principal, current_principal

router = APIRouter()


class BatchItemIn(BaseModel):
    page_id: str
    version_id: str


class BatchPublishIn(BaseModel):
    items: list[BatchItemIn] = Field(default_factory=list)
    confirm_warnings: bool = False


class BatchDiscardIn(BaseModel):
    items: list[BatchItemIn] = Field(default_factory=list)


@router.get("/edit-batches")
def list_edit_batches(
    conversation_id: str = Query(..., min_length=1, max_length=64),
    limit: int = Query(50, ge=1, le=200),
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return batch_service.list_edit_batches(
        db, principal.owner_key, conversation_id, limit=limit
    )


@router.get("/edit-batches/{batch_id}")
def get_edit_batch(
    batch_id: str,
    conversation_id: str | None = None,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return batch_service.get_edit_batch(
        db, principal.owner_key, batch_id, conversation_id=conversation_id or None
    )


@router.post("/edit-batches/{batch_id}/publish")
def publish_edit_batch(
    batch_id: str,
    body: BatchPublishIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return batch_service.publish_edit_batch(
        db,
        principal.owner_key,
        batch_id,
        [item.model_dump() for item in body.items],
        confirm_warnings=body.confirm_warnings,
    )


@router.post("/edit-batches/{batch_id}/discard")
def discard_edit_batch(
    batch_id: str,
    body: BatchDiscardIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return batch_service.discard_edit_batch(
        db,
        principal.owner_key,
        batch_id,
        [item.model_dump() for item in body.items],
    )
