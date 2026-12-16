"""预览与发布前检查。"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ...knowledge_status import VersionStatus
from ...models import KnowledgeBundleFile, KnowledgePage, KnowledgePageVersion
from . import extract
from .errors import KnowledgeNotFound
from .serializers import serialize_page, serialize_version


def preflight(db: Session, page: KnowledgePage, version: KnowledgePageVersion) -> dict:
    checks: list[dict] = []
    errors = 0
    if version.content_type == "markdown":
        content = (version.markdown_content or "").strip()
        if content:
            checks.append({"level": "ok", "text": "Markdown 内容可以正常渲染"})
            checks.append({"level": "ok", "text": f"正文 {len(content)} 字符"})
        else:
            checks.append({"level": "error", "text": "Markdown 内容为空"})
            errors += 1
        links = extract.external_link_count(content)
        if links:
            checks.append({"level": "warn", "text": f"{links} 个外部链接（提醒）"})
    else:
        bundle_file = None
        if version.bundle_id and version.html_entry_path:
            bundle_file = db.query(KnowledgeBundleFile).filter(
                KnowledgeBundleFile.bundle_id == version.bundle_id,
                KnowledgeBundleFile.path == version.html_entry_path,
            ).first()
        if bundle_file is None:
            checks.append({"level": "error", "text": "HTML 入口文件缺失或无法渲染"})
            errors += 1
        else:
            checks.append({"level": "ok", "text": "页面可以正常渲染"})
            checks.append({"level": "ok", "text": "资源文件完整"})
            try:
                from .bundles import bundle_text

                text = bundle_text(db, version.bundle_id, version.html_entry_path)
                links = extract.external_link_count(text)
                if links:
                    checks.append({"level": "warn", "text": f"{links} 个外部链接（提醒）"})
            except Exception:
                checks.append({"level": "error", "text": "HTML 资源无法读取"})
                errors += 1
    if not (page.summary or "").strip():
        checks.append({"level": "warn", "text": "尚未填写一句话摘要"})
    if not page.category_id:
        checks.append({"level": "warn", "text": "尚未归入分类"})
    conflict = bool(
        version.status == VersionStatus.PENDING.value
        and page.current_published_version_id
        and version.base_version_id != page.current_published_version_id
    )
    if conflict:
        checks.append({"level": "error", "text": "页面已更新，当前预览基于旧版本，请重新生成"})
        errors += 1
    return {
        "checks": checks,
        "errors": errors,
        "conflict": conflict,
        "can_publish": errors == 0 and not conflict,
    }


def preview_payload(db: Session, owner_key: str, version_id: str) -> dict:
    version = db.get(KnowledgePageVersion, version_id)
    if version is None or version.page_id is None:
        raise KnowledgeNotFound("版本不存在")
    page = db.get(KnowledgePage, version.page_id)
    if page is None or page.owner_key != owner_key:
        raise KnowledgeNotFound("知识页不存在")
    result = preflight(db, page, version)
    render = {
        "content_type": version.content_type,
        "markdown_content": version.markdown_content if version.content_type == "markdown" else None,
        "html_url": (
            f"/api/knowledge/preview/{version.id}/assets/{version.html_entry_path}"
            if version.content_type == "html" and version.html_entry_path
            else None
        ),
        "bundle_id": version.bundle_id,
        "html_entry_path": version.html_entry_path,
    }
    return {
        "page": serialize_page(db, page),
        "version": serialize_version(version),
        "preflight": result,
        "render": render,
    }
