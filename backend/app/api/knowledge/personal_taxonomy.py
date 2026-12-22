"""个人知识库：分类、专题集、标签与分类建议 API。"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import KnowledgeTag
from app.services.knowledge import classify, taxonomy
from app.services.knowledge.serializers import normalize_name, serialize_category
from ..core.deps import Principal, current_principal

router = APIRouter()


class CategoryIn(BaseModel):
    name: str
    parent_id: str | None = None
    description: str = ""
    aliases: list[str] = Field(default_factory=list)
    created_by: str = "user"
    sort_order: int = 0
    status: str | None = None


class CategoryPatchIn(BaseModel):
    name: str | None = None
    description: str | None = None
    aliases: list[str] | None = None
    sort_order: int | None = None
    status: str | None = None


class MergeIn(BaseModel):
    target_id: str


class ReorderCategoriesIn(BaseModel):
    parent_id: str | None = None
    ordered_ids: list[str] = Field(min_length=1)


class SuggestIn(BaseModel):
    title: str = ""
    summary: str = ""
    tags: list[str] = Field(default_factory=list)


class CollectionIn(BaseModel):
    title: str
    description: str = ""
    kind: str = "manual"


class CollectionPatchIn(BaseModel):
    title: str | None = None
    description: str | None = None
    status: str | None = None


class CollectionPageIn(BaseModel):
    page_id: str


@router.get("/categories")
def list_categories(
    include_archived: bool = False,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return taxonomy.list_categories(db, principal.owner_key, include_archived=include_archived)


@router.post("/categories")
def create_category(
    body: CategoryIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    cat = taxonomy.create_category(
        db,
        principal.owner_key,
        name=body.name,
        parent_id=body.parent_id,
        description=body.description,
        aliases=body.aliases,
        created_by=body.created_by,
        sort_order=body.sort_order,
    )
    return serialize_category(cat)


@router.post("/categories/reorder")
def reorder_categories(
    body: ReorderCategoriesIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    taxonomy.reorder_categories(
        db,
        principal.owner_key,
        parent_id=body.parent_id,
        ordered_ids=body.ordered_ids,
    )
    return {"ok": True}


@router.patch("/categories/{category_id}")
def update_category(
    category_id: str,
    body: CategoryPatchIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    cat = taxonomy.update_category(db, principal.owner_key, category_id, **body.model_dump(exclude_unset=True))
    return serialize_category(cat)


@router.delete("/categories/{category_id}")
def delete_category(
    category_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    taxonomy.delete_category(db, principal.owner_key, category_id)
    return {"ok": True}


@router.post("/categories/{category_id}/merge")
def merge_category(
    category_id: str,
    body: MergeIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    moved = taxonomy.merge_category(db, principal.owner_key, category_id, body.target_id)
    return {"ok": True, "moved_pages": moved}


@router.post("/categories/suggest")
async def suggest_category(
    body: SuggestIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return await classify.suggest_category_ai(
        db, principal.owner_key, title=body.title, summary=body.summary, tags=body.tags
    )


@router.get("/collections")
def list_collections(
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return taxonomy.list_collections(db, principal.owner_key)


@router.post("/collections")
def create_collection(
    body: CollectionIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    row = taxonomy.create_collection(
        db, principal.owner_key, title=body.title, description=body.description, kind=body.kind
    )
    return {
        "id": row.id,
        "title": row.title,
        "description": row.description,
        "kind": row.kind,
        "status": row.status,
        "page_count": 0,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


@router.patch("/collections/{collection_id}")
def update_collection(
    collection_id: str,
    body: CollectionPatchIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    row = taxonomy.update_collection(db, principal.owner_key, collection_id, **body.model_dump(exclude_unset=True))
    return {
        "id": row.id,
        "title": row.title,
        "description": row.description,
        "kind": row.kind,
        "status": row.status,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


@router.delete("/collections/{collection_id}")
def archive_collection(
    collection_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    taxonomy.update_collection(db, principal.owner_key, collection_id, status="archived")
    return {"ok": True}


@router.post("/collections/{collection_id}/pages")
def add_collection_page(
    collection_id: str,
    body: CollectionPageIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    taxonomy.add_page_to_collection(db, principal.owner_key, collection_id, body.page_id)
    return {"ok": True}


@router.delete("/collections/{collection_id}/pages/{page_id}")
def remove_collection_page(
    collection_id: str,
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    taxonomy.remove_page_from_collection(db, principal.owner_key, collection_id, page_id)
    return {"ok": True}


@router.get("/tags")
def list_tags(
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(KnowledgeTag)
        .where(KnowledgeTag.owner_key == principal.owner_key)
        .order_by(KnowledgeTag.name)
    ).scalars().all()
    return [{"id": row.id, "name": row.name, "normalized_name": row.normalized_name} for row in rows]
