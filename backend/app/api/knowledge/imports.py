"""个人知识库：导入批次 API。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.knowledge import imports as import_service
from ..core.deps import Principal, current_principal

router = APIRouter()


class ImportItemIn(BaseModel):
    index: int = 0
    title: str | None = None
    summary: str | None = None
    tags: list[str] | None = None
    category_id: str | None = None
    new_category_name: str | None = None
    new_category_parent_id: str | None = None
    accept_category: bool = False
    skip: bool = False


class ImportCommitIn(BaseModel):
    items: list[ImportItemIn] = Field(default_factory=list)
    target_collection_id: str | None = None
    new_collection_title: str | None = None


@router.post("/imports")
async def create_import(
    file: UploadFile = File(...),
    target_collection_id: str | None = Form(default=None),
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    data = await file.read()
    if len(data) > 200 * 1024 * 1024:
        from app.services.knowledge.errors import KnowledgeError

        raise KnowledgeError("文件超过 200 MB")
    batch = import_service.parse_import(
        db,
        principal.owner_key,
        filename=file.filename or "import.bin",
        data=data,
        target_collection_id=target_collection_id or None,
    )
    return import_service.serialize_import(batch)


@router.get("/imports/{batch_id}")
def get_import(
    batch_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    batch = import_service.get_import(db, principal.owner_key, batch_id)
    return import_service.serialize_import(batch)


@router.post("/imports/{batch_id}/commit")
def commit_import(
    batch_id: str,
    body: ImportCommitIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return import_service.commit_import(
        db,
        principal.owner_key,
        batch_id,
        items=[item.model_dump() for item in body.items],
        target_collection_id=body.target_collection_id,
        new_collection_title=body.new_collection_title,
    )
