"""知识页批量修改：按 source_run_id 聚合草稿，支持逐篇校验的批量发布与放弃。"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...knowledge_status import VersionStatus
from ...models import KnowledgePage, KnowledgePageVersion
from . import preview, publish as publish_service
from .errors import KnowledgeError, KnowledgeNotFound

MAX_BATCH_ITEMS = 100


def _item(db: Session, page: KnowledgePage, version: KnowledgePageVersion) -> dict:
    preflight = None
    warnings: list[str] = []
    if version.status == VersionStatus.PENDING.value:
        result = preview.preflight(db, page, version)
        preflight = result
        warnings = [
            str(check.get("text") or "")
            for check in result.get("checks", [])
            if check.get("level") == "warn" and check.get("text")
        ]
    return {
        "page_id": page.id,
        "version_id": version.id,
        "title": page.title,
        "format": version.content_type,
        "version_no": version.version_no,
        "change_summary": version.change_summary or "",
        "status": version.status,
        "page_status": page.status,
        "updated_at": version.updated_at,
        "preflight": preflight,
        "warnings": warnings,
    }


def _batch_payload(batch_id: str, items: list[dict], conversation_id: str | None) -> dict:
    counts = {
        "total": len(items),
        "pending": 0,
        "published": 0,
        "discarded": 0,
        "superseded": 0,
    }
    for item in items:
        status = str(item.get("status") or "")
        if status in counts:
            counts[status] += 1
    return {
        "batch_id": batch_id,
        "conversation_id": conversation_id,
        "counts": counts,
        "items": items,
    }


def _batch_rows(db: Session, owner_key: str, batch_id: str) -> list[tuple[KnowledgePage, KnowledgePageVersion]]:
    rows = db.execute(
        select(KnowledgePage, KnowledgePageVersion)
        .join(KnowledgePageVersion, KnowledgePageVersion.page_id == KnowledgePage.id)
        .where(
            KnowledgePage.owner_key == owner_key,
            KnowledgePageVersion.source_run_id == batch_id,
        )
        .order_by(KnowledgePageVersion.updated_at.desc(), KnowledgePage.title)
    ).all()
    return [(row[0], row[1]) for row in rows]


def get_edit_batch(
    db: Session,
    owner_key: str,
    batch_id: str,
    *,
    conversation_id: str | None = None,
) -> dict:
    rows = _batch_rows(db, owner_key, batch_id)
    if conversation_id:
        rows = [(p, v) for p, v in rows if v.source_conversation_id == conversation_id]
    if not rows:
        raise KnowledgeNotFound("修改批次不存在")
    items = [_item(db, page, version) for page, version in rows]
    conv_id = next((v.source_conversation_id for _, v in rows if v.source_conversation_id), None)
    return _batch_payload(batch_id, items, conv_id)


def list_edit_batches(
    db: Session,
    owner_key: str,
    conversation_id: str,
    *,
    limit: int = 50,
) -> dict:
    rows = db.execute(
        select(KnowledgePage, KnowledgePageVersion)
        .join(KnowledgePageVersion, KnowledgePageVersion.page_id == KnowledgePage.id)
        .where(
            KnowledgePage.owner_key == owner_key,
            KnowledgePageVersion.source_conversation_id == conversation_id,
            KnowledgePageVersion.source_run_id.is_not(None),
        )
        .order_by(KnowledgePageVersion.updated_at.desc(), KnowledgePage.title)
    ).all()
    grouped: dict[str, list[tuple[KnowledgePage, KnowledgePageVersion]]] = {}
    for row in rows:
        page, version = row[0], row[1]
        batch_id = version.source_run_id or ""
        if not batch_id:
            continue
        grouped.setdefault(batch_id, []).append((page, version))
    batches: list[dict] = []
    for batch_id, group in list(grouped.items())[: max(1, min(limit, 200))]:
        items = [_item(db, page, version) for page, version in group]
        batches.append(_batch_payload(batch_id, items, conversation_id))
    return {"conversation_id": conversation_id, "batches": batches}


def _result(page_id: str, version_id: str, status: str, **extra) -> dict:
    return {"page_id": page_id, "version_id": version_id, "status": status, **extra}


def publish_edit_batch(
    db: Session,
    owner_key: str,
    batch_id: str,
    items: list[dict] | None,
    *,
    confirm_warnings: bool = False,
) -> dict:
    requested = list(items or [])
    if len(requested) > MAX_BATCH_ITEMS:
        raise KnowledgeError(f"单次最多处理 {MAX_BATCH_ITEMS} 篇知识页")
    if not requested:
        rows = _batch_rows(db, owner_key, batch_id)
        requested = [
            {"page_id": page.id, "version_id": version.id}
            for page, version in rows
            if version.status == VersionStatus.PENDING.value
        ]
    results: list[dict] = []
    for raw in requested:
        page_id = str((raw or {}).get("page_id") or "")
        version_id = str((raw or {}).get("version_id") or "")
        page = db.get(KnowledgePage, page_id)
        version = db.get(KnowledgePageVersion, version_id)
        if page is None or page.owner_key != owner_key or version is None or version.page_id != page.id:
            results.append(_result(page_id, version_id, "failed", error="知识页或版本不存在"))
            continue
        if version.source_run_id != batch_id:
            results.append(_result(page_id, version_id, "failed", error="草稿已由新的修改批次更新，请刷新后重试"))
            continue
        if version.status == VersionStatus.PUBLISHED.value:
            results.append(_result(page_id, version_id, "already_processed", title=page.title))
            continue
        if version.status != VersionStatus.PENDING.value:
            results.append(_result(page_id, version_id, "already_processed", title=page.title))
            continue
        if page.pending_version_id != version.id:
            results.append(_result(page_id, version_id, "failed", title=page.title, error="该版本已不是当前待确认版本"))
            continue
        try:
            check = preview.preflight(db, page, version)
        except Exception as exc:  # noqa: BLE001
            results.append(_result(page_id, version_id, "failed", title=page.title, error=str(exc)[:300]))
            continue
        if check.get("conflict"):
            results.append(_result(page_id, version_id, "failed", title=page.title, error="页面已更新，请重新生成草稿"))
            continue
        if check.get("errors"):
            message = "；".join(
                str(c.get("text") or "") for c in check.get("checks", []) if c.get("level") == "error"
            )
            results.append(_result(page_id, version_id, "failed", title=page.title, error=message or "发布前检查未通过"))
            continue
        warnings = [
            str(c.get("text") or "")
            for c in check.get("checks", [])
            if c.get("level") == "warn" and c.get("text")
        ]
        if warnings and not confirm_warnings:
            results.append(
                _result(page_id, version_id, "needs_confirmation", title=page.title, warnings=warnings)
            )
            continue
        try:
            published = publish_service.publish_version(
                db,
                owner_key,
                page.id,
                version.id,
                confirmed_by=owner_key,
                defer_index=True,
            )
        except Exception as exc:  # noqa: BLE001 - 单篇失败不阻塞其他页面
            db.rollback()
            results.append(
                _result(page_id, version_id, "failed", title=page.title, error=str(exc)[:300])
            )
            continue
        results.append(
            _result(
                page_id,
                version_id,
                "published",
                title=page.title,
                warnings=warnings,
                sync_status=published.get("sync_status"),
            )
        )
    counts: dict[str, int] = {}
    for item in results:
        status = str(item.get("status") or "failed")
        counts[status] = counts.get(status, 0) + 1
    return {"batch_id": batch_id, "results": results, "counts": counts}


def discard_edit_batch(
    db: Session,
    owner_key: str,
    batch_id: str,
    items: list[dict] | None,
) -> dict:
    requested = list(items or [])
    if len(requested) > MAX_BATCH_ITEMS:
        raise KnowledgeError(f"单次最多处理 {MAX_BATCH_ITEMS} 篇知识页")
    if not requested:
        rows = _batch_rows(db, owner_key, batch_id)
        requested = [
            {"page_id": page.id, "version_id": version.id}
            for page, version in rows
            if version.status == VersionStatus.PENDING.value
        ]
    results: list[dict] = []
    for raw in requested:
        page_id = str((raw or {}).get("page_id") or "")
        version_id = str((raw or {}).get("version_id") or "")
        page = db.get(KnowledgePage, page_id)
        version = db.get(KnowledgePageVersion, version_id)
        if page is None or page.owner_key != owner_key or version is None or version.page_id != page.id:
            results.append(_result(page_id, version_id, "failed", error="知识页或版本不存在"))
            continue
        if version.source_run_id != batch_id:
            results.append(_result(page_id, version_id, "failed", error="草稿已由新的修改批次更新，请刷新后重试"))
            continue
        if version.status != VersionStatus.PENDING.value:
            results.append(_result(page_id, version_id, "already_processed", title=page.title))
            continue
        if page.pending_version_id != version.id:
            results.append(_result(page_id, version_id, "failed", title=page.title, error="该版本已不是当前待确认版本"))
            continue
        try:
            publish_service.discard_pending(db, owner_key, page.id, version.id)
        except Exception as exc:  # noqa: BLE001
            db.rollback()
            results.append(
                _result(page_id, version_id, "failed", title=page.title, error=str(exc)[:300])
            )
            continue
        results.append(_result(page_id, version_id, "discarded", title=page.title))
    counts: dict[str, int] = {}
    for item in results:
        status = str(item.get("status") or "failed")
        counts[status] = counts.get(status, 0) + 1
    return {"batch_id": batch_id, "results": results, "counts": counts}
