"""导入批次：Markdown 文件、单 HTML 文件与 HTML 专题包 zip。

解析阶段只生成候选页面与元信息建议，不创建知识页/分类；
commit 阶段由用户确认每一项的标题、分类与标签后再生成 pending 版本。
"""

from __future__ import annotations

import io
import re
from pathlib import Path, PurePosixPath
from uuid import uuid4
import zipfile

from sqlalchemy.orm import Session

from ...knowledge_status import CreatorType, ImportStatus, PageFormat, PageStatus
from ...models import KnowledgeImportBatch, KnowledgePage, now
from . import classify, extract, publish as publish_service, store, taxonomy
from .bundles import save_bundle
from .errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound

MAX_ZIP_FILES = 1000
MAX_ZIP_BYTES = 100 * 1024 * 1024
TEXT_SUFFIXES = {".html", ".htm", ".md", ".markdown", ".txt", ".css", ".js", ".json", ".svg", ".xml"}
ALLOWED_SUFFIXES = TEXT_SUFFIXES | {".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".woff", ".woff2", ".ttf", ".otf", ".ico", ".mp4", ".webm", ".pdf"}


def _parse_frontmatter(text: str) -> tuple[dict, str]:
    if not text.startswith("---"):
        return {}, text
    lines = text.splitlines()
    meta: dict = {}
    end = None
    for index in range(1, len(lines)):
        if lines[index].strip() == "---":
            end = index
            break
    if end is None:
        return {}, text
    for line in lines[1:end]:
        if ":" not in line:
            continue
        key, value = line.split(":", 1)
        key = key.strip().lower()
        value = value.strip().strip("\"'")
        if key == "tags":
            tags = [v.strip() for v in re.split(r"[,，]", value.strip("[]")) if v.strip()]
            meta[key] = tags
        elif key in ("title", "summary", "description", "category"):
            meta[key] = value
    return meta, "\n".join(lines[end + 1 :])


def _markdown_candidate(content: str, fallback_title: str) -> dict:
    meta, body = _parse_frontmatter(content)
    title = (meta.get("title") or extract.markdown_title(body, fallback_title) or fallback_title)[:255]
    summary = (meta.get("summary") or meta.get("description") or extract.markdown_summary(body))[:500]
    return {
        "title": title,
        "summary": summary,
        "format": PageFormat.MARKDOWN.value,
        "tags": meta.get("tags") or [],
        "suggested_category_name": meta.get("category") or "",
        "markdown_content": body,
        "html_entry_path": None,
        "preview_text": extract.markdown_summary(body)[:200],
    }


def _html_candidate(content: str, entry_path: str, fallback_title: str) -> dict:
    title = extract.extract_title(content, fallback_title or Path(entry_path).stem)
    return {
        "title": title[:255],
        "summary": extract.extract_summary(content)[:500],
        "format": PageFormat.HTML.value,
        "tags": [],
        "suggested_category_name": "",
        "markdown_content": None,
        "html_entry_path": entry_path,
        "preview_text": extract.extract_summary(content)[:200],
    }


def _attach_suggestions(db: Session, owner_key: str, candidates: list[dict]) -> None:
    for item in candidates:
        suggestion = classify.suggest_category(
            db,
            owner_key,
            title=item.get("title", ""),
            summary=item.get("summary", ""),
            tags=item.get("tags") or [],
        )
        if suggestion.get("mode") == "new" and item.get("suggested_category_name"):
            suggestion["proposed_name"] = item["suggested_category_name"][:40]
        item["category_suggestion"] = suggestion


def _safe_zip_entries(data: bytes) -> dict[str, bytes]:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise KnowledgeError("压缩包损坏或不是 zip 文件") from exc
    files: dict[str, bytes] = {}
    total = 0
    with archive:
        infos = [info for info in archive.infolist() if not info.is_dir()]
        if len(infos) > MAX_ZIP_FILES:
            raise KnowledgeError("专题包文件数量超过限制")
        if sum(max(0, info.file_size) for info in infos) > MAX_ZIP_BYTES:
            raise KnowledgeError("专题包解压后超过大小限制")
        for info in infos:
            raw = info.filename.replace("\\", "/")
            if "__MACOSX" in raw.split("/") or raw.split("/")[-1].startswith("._"):
                continue
            parsed = PurePosixPath(raw)
            if parsed.is_absolute() or ".." in parsed.parts or "\x00" in raw:
                raise KnowledgeError("压缩包包含非法路径")
            rel = parsed.as_posix().lstrip("./")
            if not rel:
                continue
            if Path(rel).suffix.lower() not in ALLOWED_SUFFIXES:
                continue
            content = archive.read(info)
            total += len(content)
            if total > MAX_ZIP_BYTES:
                raise KnowledgeError("专题包解压后超过大小限制")
            files[rel] = content
    if not files:
        raise KnowledgeError("压缩包内没有可导入的文件")
    return files


def _pick_root(files: dict[str, bytes], names: list[str]) -> str:
    for candidate in ("index.html", "index.htm"):
        if candidate in files:
            return candidate
    for name in names:
        if Path(name).stem.lower() in ("index", "readme"):
            return name
    return sorted(names, key=lambda p: (p.count("/"), len(p), p))[0]


def parse_import(
    db: Session,
    owner_key: str,
    *,
    filename: str,
    data: bytes,
    target_collection_id: str | None = None,
) -> KnowledgeImportBatch:
    safe_name = Path(filename or "import.bin").name
    suffix = Path(safe_name).suffix.lower()
    if suffix not in {".md", ".markdown", ".html", ".htm", ".zip"}:
        raise KnowledgeError("只支持 Markdown / HTML / zip 专题包")
    batch_id = str(uuid4())
    payload: dict = {"filename": safe_name, "candidates": [], "bundle_id": None}

    if suffix in {".md", ".markdown"}:
        text = data.decode("utf-8-sig", errors="replace")
        candidate = _markdown_candidate(text, Path(safe_name).stem)
        payload["candidates"].append(candidate)
        kind = "markdown"
    elif suffix in {".html", ".htm"}:
        html = data.decode("utf-8-sig", errors="replace")
        bundle = save_bundle(db, owner_key, {"index.html": data}, root_entry="index.html")
        candidate = _html_candidate(html, "index.html", Path(safe_name).stem)
        candidate["bundle_id"] = bundle.id
        payload["bundle_id"] = bundle.id
        payload["candidates"].append(candidate)
        kind = "html"
    else:
        files = _safe_zip_entries(data)
        html_names = [name for name in files if Path(name).suffix.lower() in (".html", ".htm")]
        if not html_names:
            raise KnowledgeError("zip 专题包中未找到 HTML 页面")
        bundle = save_bundle(db, owner_key, files, root_entry=_pick_root(files, html_names))
        payload["bundle_id"] = bundle.id
        for name in sorted(html_names, key=lambda p: (p.count("/"), len(p), p)):
            html = files[name].decode("utf-8-sig", errors="replace")
            candidate = _html_candidate(html, name, Path(name).stem)
            candidate["bundle_id"] = bundle.id
            candidate["is_root"] = name == bundle.root_entry
            payload["candidates"].append(candidate)
        kind = "html_bundle"

    if not payload["candidates"]:
        raise KnowledgeError("没有解析到可导入页面")
    _attach_suggestions(db, owner_key, payload["candidates"])
    batch = KnowledgeImportBatch(
        id=batch_id,
        owner_key=owner_key,
        kind=kind,
        filename=safe_name,
        status=ImportStatus.PREVIEW_READY.value,
        detected_pages=len(payload["candidates"]),
        target_collection_id=target_collection_id,
        payload_json=payload,
        error=None,
        created_at=now(),
        updated_at=now(),
    )
    db.add(batch)
    db.commit()
    db.refresh(batch)
    return batch


def serialize_import(batch: KnowledgeImportBatch) -> dict:
    payload = batch.payload_json or {}
    return {
        "id": batch.id,
        "kind": batch.kind,
        "filename": batch.filename,
        "status": batch.status,
        "detected_pages": batch.detected_pages,
        "target_collection_id": batch.target_collection_id,
        "error": batch.error,
        "bundle_id": payload.get("bundle_id"),
        "candidates": payload.get("candidates", []),
        "created_pages": payload.get("created_pages", []),
        "created_at": batch.created_at,
        "updated_at": batch.updated_at,
    }


def get_import(db: Session, owner_key: str, batch_id: str) -> KnowledgeImportBatch:
    batch = db.get(KnowledgeImportBatch, batch_id)
    if batch is None or batch.owner_key != owner_key:
        raise KnowledgeNotFound("导入批次不存在")
    return batch


def commit_import(
    db: Session,
    owner_key: str,
    batch_id: str,
    *,
    items: list[dict] | None = None,
    target_collection_id: str | None = None,
    new_collection_title: str | None = None,
    created_by_type: str = CreatorType.IMPORT.value,
) -> dict:
    batch = get_import(db, owner_key, batch_id)
    if batch.status == ImportStatus.IMPORTED.value:
        raise KnowledgeConflict("该导入批次已完成")
    if batch.status != ImportStatus.PREVIEW_READY.value:
        raise KnowledgeError("当前导入批次不可提交")
    payload = dict(batch.payload_json or {})
    candidates = payload.get("candidates", [])
    if not candidates:
        raise KnowledgeError("导入批次没有候选页面")
    overrides = {int(item.get("index", i)): item for i, item in enumerate(items or [])}

    collection_id = target_collection_id or batch.target_collection_id
    if new_collection_title:
        coll = taxonomy.create_collection(db, owner_key, title=new_collection_title, description="由导入创建")
        collection_id = coll.id
    if collection_id:
        from ...models import KnowledgeCollection

        coll = db.get(KnowledgeCollection, collection_id)
        if coll is None or coll.owner_key != owner_key:
            raise KnowledgeError("目标专题集不存在")

    created: list[dict] = []
    for index, candidate in enumerate(candidates):
        override = overrides.get(index, {})
        if override.get("skip"):
            continue
        title = (override.get("title") or candidate.get("title") or "未命名页面").strip()[:255]
        summary = override.get("summary", candidate.get("summary", ""))
        tags = override.get("tags", candidate.get("tags", []))
        category_id = override.get("category_id")
        # 人工确认的新分类：可以显式传 new_category_name + parent_id
        if not category_id and override.get("new_category_name"):
            cat = taxonomy.create_category(
                db,
                owner_key,
                name=override["new_category_name"],
                parent_id=override.get("new_category_parent_id"),
                created_by="user",
            )
            category_id = cat.id
        if not category_id and candidate.get("suggested_category_name") and override.get("accept_category"):
            cat = taxonomy.create_category(
                db, owner_key, name=candidate["suggested_category_name"], created_by="user"
            )
            category_id = cat.id
        page, version = store.create_page(
            db,
            owner_key,
            title=title,
            format=candidate.get("format", PageFormat.MARKDOWN.value),
            summary=summary,
            category_id=category_id,
            markdown_content=candidate.get("markdown_content"),
            bundle_id=candidate.get("bundle_id") or payload.get("bundle_id"),
            html_entry_path=candidate.get("html_entry_path"),
            tags=tags,
            collection_ids=[collection_id] if collection_id else [],
            change_summary=f"从 {batch.filename or '导入文件'} 导入",
            created_by_type=created_by_type,
            source_import_id=batch.id,
            source_type="import",
            source_id=batch.id,
        )
        # 导入解析成功即直接发布，不再让用户逐页确认；发布失败时保留为待确认草稿
        published = False
        publish_error = None
        try:
            published_result = publish_service.publish_version(
                db,
                owner_key,
                page.id,
                version.id,
                confirmed_by="import",
                defer_index=True,
            )
            published = published_result["page"]["status"] == PageStatus.PUBLISHED.value
        except Exception as exc:  # noqa: BLE001 - 单篇发布失败不阻断整批导入
            db.rollback()
            publish_error = str(exc)[:300]
        created.append(
            {
                "index": index,
                "page_id": page.id,
                "version_id": version.id,
                "title": page.title,
                "format": page.format,
                "published": published,
                "publish_error": publish_error,
            }
        )
    if not created:
        raise KnowledgeError("没有可导入的页面")
    payload["created_pages"] = created
    payload["target_collection_id"] = collection_id
    batch.payload_json = payload
    batch.target_collection_id = collection_id
    batch.status = ImportStatus.IMPORTED.value
    batch.updated_at = now()
    db.commit()
    pages = [db.get(KnowledgePage, item["page_id"]) for item in created]
    return {
        "import": serialize_import(batch),
        "pages": [store.get_page_detail(db, owner_key, page.id) for page in pages if page is not None],
    }
