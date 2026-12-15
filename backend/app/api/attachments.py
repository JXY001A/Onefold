"""会话附件上传、状态查询与预览/下载。"""

from __future__ import annotations

import mimetypes
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from app.config import settings
from app.roles import OwnerKind
from app.services.attachments import (
    AttachmentError,
    attachment_payload,
    create_attachment,
    get_attachment,
)
from app.services.attachments.store import delete_unbound_attachment
from app.services.files.refs import preview_kind
from .core.deps import Principal, current_principal

router = APIRouter()


def _require_user(principal: Principal) -> None:
    if principal.kind != OwnerKind.USER:
        raise HTTPException(403, "登录后才能上传附件")


@router.post("")
async def upload_attachment(
    file: UploadFile = File(...),
    principal: Principal = Depends(current_principal),
):
    _require_user(principal)
    max_bytes = settings.attachments_max_mb * 1024 * 1024
    data = await file.read(max_bytes + 1)
    try:
        row = await run_in_threadpool(
            create_attachment,
            principal.owner_key,
            filename=file.filename or "file",
            mime=file.content_type,
            data=data,
        )
    except AttachmentError as exc:
        status = 413 if "超过" in str(exc) else 400
        raise HTTPException(status, str(exc)) from exc
    return attachment_payload(row)


@router.get("/{attachment_id}")
def attachment_info(
    attachment_id: str,
    principal: Principal = Depends(current_principal),
):
    row = get_attachment(principal.owner_key, attachment_id)
    if row is None:
        raise HTTPException(404, "附件不存在")
    return attachment_payload(row)


@router.api_route("/{attachment_id}/content", methods=["GET", "HEAD"])
def attachment_content(
    attachment_id: str,
    inline: int = Query(0, ge=0, le=1),
    download: int = Query(0, ge=0, le=1),
    principal: Principal = Depends(current_principal),
):
    row = get_attachment(principal.owner_key, attachment_id)
    if row is None:
        raise HTTPException(404, "附件不存在")
    path = Path(row.path)
    if not path.is_file():
        raise HTTPException(404, "附件文件不存在")
    name = row.filename or path.name
    mime = row.mime or mimetypes.guess_type(name)[0] or "application/octet-stream"
    kind = preview_kind(name, mime)
    as_attachment = bool(download) or not inline or kind == "other"
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
    }
    if kind == "html":
        headers["Content-Security-Policy"] = "sandbox allow-scripts"
    return FileResponse(
        path,
        media_type=mime,
        filename=name,
        content_disposition_type="attachment" if as_attachment else "inline",
        headers=headers,
    )


@router.delete("/{attachment_id}")
def delete_attachment(
    attachment_id: str,
    principal: Principal = Depends(current_principal),
):
    try:
        removed = delete_unbound_attachment(principal.owner_key, attachment_id)
    except AttachmentError as exc:
        raise HTTPException(400, str(exc)) from exc
    if not removed:
        raise HTTPException(404, "附件不存在")
    return {"ok": True}
