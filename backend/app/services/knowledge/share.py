"""知识页固定分享链接：仅指向正式发布的当前版本，一个页面复用同一个 token。"""

from __future__ import annotations

import secrets
from urllib.parse import quote

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...knowledge_status import PageStatus, VersionStatus
from ...models import KnowledgePage, KnowledgePageVersion, KnowledgeShare
from . import store
from .errors import KnowledgeConflict, KnowledgeNotFound


def _published_version(db: Session, page: KnowledgePage) -> KnowledgePageVersion | None:
    if page.status != PageStatus.PUBLISHED.value or not page.current_published_version_id:
        return None
    version = db.get(KnowledgePageVersion, page.current_published_version_id)
    if version is None or version.status != VersionStatus.PUBLISHED.value:
        return None
    return version


def create_share_link(db: Session, page: KnowledgePage) -> str:
    """返回页面的固定分享 token；未正式发布的页面不允许分享。"""
    if _published_version(db, page) is None:
        raise KnowledgeConflict("仅正式发布后的内容可以分享")
    share = db.scalar(select(KnowledgeShare).where(KnowledgeShare.page_id == page.id))
    if share is None:
        token = secrets.token_urlsafe(24)
        while db.get(KnowledgeShare, token) is not None:
            token = secrets.token_urlsafe(24)
        share = KnowledgeShare(token=token, page_id=page.id, owner_key=page.owner_key)
        db.add(share)
        db.commit()
    return share.token


def resolve_share(db: Session, token: str) -> tuple[KnowledgePage, KnowledgePageVersion]:
    """按分享 token 解析出当前正式发布的内容；失效或下架统一按不存在处理。"""
    share = db.get(KnowledgeShare, token)
    if share is None:
        raise KnowledgeNotFound("分享链接不存在")
    page = db.get(KnowledgePage, share.page_id)
    if page is None or page.owner_key != share.owner_key:
        raise KnowledgeNotFound("分享链接已失效")
    version = _published_version(db, page)
    if version is None:
        raise KnowledgeNotFound("分享内容已下架或未发布")
    return page, version


def share_payload(db: Session, token: str) -> dict:
    page, version = resolve_share(db, token)
    meta = store.serialize_page(db, page, current_version=version)
    html_url = None
    if version.content_type == "html" and version.html_entry_path:
        entry = "/".join(quote(part) for part in version.html_entry_path.split("/"))
        html_url = f"/api/knowledge/share/{token}/assets/{entry}"
    published_at = page.published_at or version.confirmed_at or version.updated_at
    return {
        "token": token,
        "title": page.title,
        "summary": page.summary,
        "format": version.content_type,
        "version_no": version.version_no,
        "category_path": meta.get("category_path") or "",
        "tags": meta.get("tags") or [],
        "published_at": published_at.isoformat() if published_at else None,
        "updated_at": version.updated_at.isoformat() if version.updated_at else None,
        "content_type": version.content_type,
        "markdown_content": version.markdown_content if version.content_type == "markdown" else None,
        "html_url": html_url,
        "download_url": f"/api/knowledge/share/{token}/download",
    }
