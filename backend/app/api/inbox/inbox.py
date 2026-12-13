"""通用消息盒子 API：列表、未读、已读。"""

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.inbox import list_messages, mark_all_read, mark_read, unread_count
from ..core.deps import Principal, current_principal

router = APIRouter()


class ReadIn(BaseModel):
    ids: list[str]


@router.get("")
def get_messages(
    limit: int = Query(30, ge=1, le=100),
    before_seq: int | None = Query(None, ge=1),
    unread: int = Query(0, ge=0, le=1),
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return list_messages(
        db,
        owner_key=principal.owner_key,
        limit=limit,
        before_seq=before_seq,
        unread_only=bool(unread),
    )


@router.get("/unread")
def get_unread(
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return {"unread": unread_count(db, principal.owner_key)}


@router.post("/read")
def read_messages(
    body: ReadIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return {"updated": mark_read(db, principal.owner_key, body.ids)}


@router.post("/read-all")
def read_all(
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return {"updated": mark_all_read(db, principal.owner_key)}
