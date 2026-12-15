"""Artifact 预览与下载：只返回当前 owner 登记过的文件。"""

import mimetypes
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse

from app.services.artifacts.store import get_owned
from .core.deps import Principal, current_principal

router = APIRouter()
INLINE_MIME = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "text/html",
    "text/markdown",
    "text/plain",
    "text/csv",
    "application/json",
}


@router.api_route("/{artifact_id}", methods=["GET", "HEAD"])
def get_artifact(
    artifact_id: str,
    inline: int = Query(0, ge=0, le=1),
    principal: Principal = Depends(current_principal),
):
    found = get_owned(artifact_id, principal.owner_key)
    if found is None:
        raise HTTPException(404, "文件不存在")
    row, path = found
    filename = row.filename or Path(row.path).name
    mime = mimetypes.guess_type(filename)[0] or row.mime or "application/octet-stream"
    disposition = "inline" if inline and mime in INLINE_MIME else "attachment"
    headers = {"X-Content-Type-Options": "nosniff"}
    if mime == "text/html":
        headers["Content-Security-Policy"] = "sandbox allow-scripts"
    return FileResponse(
        path,
        media_type=mime,
        filename=filename,
        content_disposition_type=disposition,
        headers=headers,
    )
