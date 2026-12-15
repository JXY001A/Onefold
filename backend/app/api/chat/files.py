"""会话工作区文件预览/下载：只读、按 owner + conversation 鉴权。"""

from __future__ import annotations

import mimetypes
from pathlib import PurePosixPath

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse

from app.services.files.refs import preview_kind
from app.services.sandbox import workspace
from app.services.sandbox.path_safety import PathSafetyError
from ..core.deps import Principal, current_principal

router = APIRouter()


@router.api_route(
    "/conversations/{conversation_id}/workspace/{file_path:path}",
    methods=["GET", "HEAD"],
)
def get_workspace_file(
    conversation_id: str,
    file_path: str,
    inline: int = Query(0, ge=0, le=1),
    download: int = Query(0, ge=0, le=1),
    principal: Principal = Depends(current_principal),
):
    parts = PurePosixPath(file_path or "").parts
    if not parts or ".onefold" in parts:
        raise HTTPException(404, "文件不存在")
    virtual = f"/workspace/{file_path}"
    try:
        resolved = workspace.resolve(
            principal.owner_key, conversation_id, frozenset(), virtual
        )
    except PathSafetyError as exc:
        raise HTTPException(404, str(exc)) from exc
    if not resolved.parts:
        raise HTTPException(404, "文件不存在")
    target = resolved.root
    for part in resolved.parts:
        target = target / part
        if target.is_symlink():
            raise HTTPException(404, "文件不存在")
    if not target.is_file():
        raise HTTPException(404, "文件不存在")

    name = resolved.parts[-1]
    mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
    kind = preview_kind(name, mime)
    as_attachment = bool(download) or not inline or kind == "other"
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
    }
    if kind == "html":
        # 即使被直接打开也限制在独立沙箱源中，不能读取主站 Cookie/父页面
        headers["Content-Security-Policy"] = "sandbox allow-scripts"
    return FileResponse(
        target,
        media_type=mime,
        filename=name,
        content_disposition_type="attachment" if as_attachment else "inline",
        headers=headers,
    )
