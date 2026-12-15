"""附件工具：读取已绑定附件的完整解析结果，或对图片做精确识别。"""

from __future__ import annotations

import asyncio
import tempfile
from pathlib import Path, PurePosixPath
from typing import Protocol

from sqlalchemy import select

from app.config import settings
from app.db import SessionLocal
from app.models import Attachment
from app.services.attachments.analyzer import (
    AttachmentParseError,
    analyze_image_for_tool,
)
from app.services.files.refs import preview_kind
from app.services.sandbox import workspace
from app.services.sandbox.path_safety import PathSafetyError

READ_ATTACHMENT = "read_attachment"
ANALYZE_IMAGE = "analyze_image"


class AttachmentScope(Protocol):
    owner_key: str
    conversation_id: str | None


READ_ATTACHMENT_SPEC = {
    "type": "function",
    "function": {
        "name": READ_ATTACHMENT,
        "description": "读取本轮或本会话已绑定附件的完整解析结果（正文/摘要/解析状态）。上下文中的附件摘要被截断或仍在解析时使用。",
        "parameters": {
            "type": "object",
            "properties": {
                "attachment_id": {"type": "string", "description": "附件 ID；与 path 二选一，兼容误传工作区路径"},
                "path": {
                    "type": "string",
                    "description": "附件工作区路径，如 /workspace/uploads/xxx.pdf",
                },
            },
        },
    },
}

ANALYZE_IMAGE_SPEC = {
    "type": "function",
    "function": {
        "name": ANALYZE_IMAGE,
        "description": "对用户上传的图片或当前会话 /workspace 下的图片（含 run_code 生成的图片）做精确识别：优先本地 OCR，复杂版式或需要回答具体问题时调用视觉模型。",
        "parameters": {
            "type": "object",
            "properties": {
                "attachment_id": {"type": "string", "description": "附件 ID；与 path 二选一，兼容误传工作区路径"},
                "path": {
                    "type": "string",
                    "description": "图片路径，如 /workspace/uploads/<id>_xxx.png 或 /workspace/xxx.png；与 attachment_id 二选一",
                },
                "question": {
                    "type": "string",
                    "description": "希望从图片中确认的具体问题；不填则提取文字并概括内容",
                },
            },
        },
    },
}

MAX_READ_CHARS = 20000


def _clean_scope(scope: AttachmentScope | None) -> AttachmentScope | None:
    if not scope or not scope.owner_key or not scope.conversation_id:
        return None
    return scope


def _split_target(args: dict) -> tuple[str, str]:
    attachment_id = str(args.get("attachment_id") or "").strip()
    path = str(args.get("path") or "").strip()
    # 模型偶尔把工作区路径放进 attachment_id 字段；含路径分隔符时统一按 path 处理
    if attachment_id and ("/" in attachment_id or "\\" in attachment_id):
        if not path:
            path = attachment_id
        attachment_id = ""
    if path and not path.startswith("/"):
        path = f"/workspace/{path}"
    return attachment_id, path


def _find_attachment(
    owner_key: str, conversation_id: str, args: dict
) -> dict | None:
    attachment_id, path = _split_target(args)
    if not attachment_id and not path:
        return None
    with SessionLocal() as db:
        if attachment_id:
            row = db.get(Attachment, attachment_id)
            if row is None or row.owner_key != owner_key:
                return None
        else:
            rows = db.execute(
                select(Attachment)
                .where(
                    Attachment.owner_key == owner_key,
                    Attachment.conversation_id == conversation_id,
                )
                .order_by(Attachment.created_at.desc())
            ).scalars().all()
            row = next(
                (
                    item
                    for item in rows
                    if item.workspace_path == path or item.filename == path
                ),
                None,
            )
            if row is None and path.startswith("/workspace/uploads/"):
                base = PurePosixPath(path).name
                row = next(
                    (
                        item
                        for item in rows
                        if item.filename == base
                        or (
                            item.workspace_path
                            and PurePosixPath(item.workspace_path).name == base
                        )
                    ),
                    None,
                )
            if row is None:
                return None
        if row.conversation_id != conversation_id:
            return None
        return {
            "id": row.id,
            "filename": row.filename,
            "mime": row.mime,
            "kind": row.kind,
            "path": row.path,
            "workspace_path": row.workspace_path,
            "size": row.size,
            "parse_status": row.parse_status,
            "parse_source": row.parse_source,
            "parse_error": row.parse_error,
            "extracted_text": row.extracted_text,
            "vision_summary": row.vision_summary,
        }


def _attachment_summary(row: dict) -> str:
    summary = (row.get("vision_summary") or "").strip()
    extracted = (row.get("extracted_text") or "").strip()
    if summary and extracted and summary != extracted:
        return f"{summary}\n\nOCR/正文：\n{extracted}"
    return summary or extracted


async def run_read_attachment(args: dict, scope: AttachmentScope | None):
    scope = _clean_scope(scope)
    if scope is None:
        return "缺少会话身份，无法读取附件。", "缺少身份", False, "attachment_scope_missing", None
    row = await asyncio.to_thread(
        _find_attachment, scope.owner_key, scope.conversation_id, args
    )
    if row is None:
        return "附件不存在、未绑定到当前会话或无权访问。", "附件不存在", False, "attachment_not_found", None
    status = row["parse_status"]
    header = (
        f"[附件 {row['filename']} · {row['mime'] or 'unknown'} · "
        f"状态 {status} · 来源 {row.get('parse_source') or 'pending'}]"
    )
    if status == "ready":
        content = _attachment_summary(row)
        clipped = content[:MAX_READ_CHARS]
        suffix = "\n（内容已截断）" if len(content) > len(clipped) else ""
        text = f"{header}\n{clipped or '（文件无可提取文字）'}{suffix}"
        return (
            text,
            f"读取附件 {row['filename']}",
            True,
            None,
            {
                "attachment_id": row["id"],
                "filename": row["filename"],
                "parse_status": status,
                "parse_source": row["parse_source"],
                "content_chars": len(content),
                "truncated": len(content) > len(clipped),
            },
        )
    if status == "failed":
        error = row.get("parse_error") or "未知错误"
        return (
            f"{header}\n解析失败：{error}",
            "附件解析失败",
            True,
            None,
            {
                "attachment_id": row["id"],
                "filename": row["filename"],
                "parse_status": status,
                "error": error,
            },
        )
    text = f"{header}\n附件仍在解析中；可告知用户已收到文件，或稍后再次读取。"
    return (
        text,
        "附件解析中",
        True,
        None,
        {
            "attachment_id": row["id"],
            "filename": row["filename"],
            "parse_status": status,
        },
    )


async def _analyze_workspace_image(
    scope: AttachmentScope, path: str, question: str | None
):
    raw = path.strip()
    if not raw.startswith("/workspace/"):
        return "只支持分析当前会话 /workspace 下的图片。", "路径不支持", False, "bad_image_path", None
    filename = PurePosixPath(raw).name
    if not filename or preview_kind(filename, None) != "image":
        return "该文件不是图片，不能调用 analyze_image。", "不是图片", False, "not_image", None
    max_bytes = max(1, int(settings.attachments_max_mb)) * 1024 * 1024
    try:
        result = await asyncio.to_thread(
            workspace.read_bytes,
            scope.owner_key,
            scope.conversation_id,
            frozenset(),
            raw,
            max_bytes=max_bytes,
        )
    except (PathSafetyError, OSError) as exc:
        return (
            f"工作区图片不存在或无法访问：{exc}",
            "图片不存在",
            False,
            "workspace_image_unavailable",
            {"path": raw},
        )
    suffix = Path(filename).suffix.lower() or ".img"
    try:
        with tempfile.TemporaryDirectory(prefix="onefold-img-") as tmp_dir:
            temp_path = Path(tmp_dir) / f"image{suffix}"
            temp_path.write_bytes(result["data"])
            text = await asyncio.to_thread(analyze_image_for_tool, temp_path, question)
    except (AttachmentParseError, OSError) as exc:
        return (
            f"图片分析失败：{exc}",
            "图片分析失败",
            False,
            str(exc),
            {"path": result["path"], "filename": filename},
        )
    return (
        f"[图片 {result['path']}]\n{text}",
        f"分析图片 {filename}",
        True,
        None,
        {
            "path": result["path"],
            "filename": filename,
            "question": question or "",
            "chars": len(text),
            "source": "workspace",
        },
    )


async def run_analyze_image(args: dict, scope: AttachmentScope | None):
    scope = _clean_scope(scope)
    if scope is None:
        return "缺少会话身份，无法分析图片。", "缺少身份", False, "attachment_scope_missing", None
    _attachment_id, path = _split_target(args)
    question = str(args.get("question") or "").strip() or None
    row = await asyncio.to_thread(
        _find_attachment, scope.owner_key, scope.conversation_id, args
    )
    if row is None:
        if path:
            return await _analyze_workspace_image(scope, path, question)
        return "图片附件不存在、未绑定到当前会话或无权访问。", "附件不存在", False, "attachment_not_found", None
    if row.get("kind") != "image" and preview_kind(row["filename"], row.get("mime")) != "image":
        return "该附件不是图片，不能调用 analyze_image。", "不是图片", False, "not_image", None
    file_path = Path(str(row["path"]))
    if not file_path.is_file():
        return "附件文件不存在或已被清理。", "附件文件不存在", False, "attachment_missing_file", None
    try:
        text = await asyncio.to_thread(analyze_image_for_tool, file_path, question)
    except AttachmentParseError as exc:
        return (
            f"图片分析失败：{exc}",
            "图片分析失败",
            False,
            str(exc),
            {
                "attachment_id": row["id"],
                "filename": row["filename"],
            },
        )
    return (
        f"[图片 {row['filename']}]\n{text}",
        f"分析图片 {row['filename']}",
        True,
        None,
        {
            "attachment_id": row["id"],
            "filename": row["filename"],
            "question": question or "",
            "chars": len(text),
        },
    )
