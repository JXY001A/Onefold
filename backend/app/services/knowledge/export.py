"""知识页导出：把当前版本导出为可下载的 Markdown 或单文件 HTML。"""

from __future__ import annotations

import re
from urllib.parse import quote

from fastapi.responses import Response
from sqlalchemy.orm import Session

from ...models import KnowledgePage, KnowledgePageVersion
from .bundles import render_html_with_inlined_assets
from .errors import KnowledgeNotFound


def _disposition(title: str, suffix: str) -> str:
    base = re.sub(r'[\\/:*?"<>|\r\n]+', "_", (title or "知识页").strip())[:120] or "知识页"
    fallback = f"knowledge{suffix}"
    return f"attachment; filename=\"{fallback}\"; filename*=UTF-8''{quote(base + suffix)}"


def build_download_response(
    db: Session, page: KnowledgePage, version: KnowledgePageVersion
) -> Response:
    """按版本内容生成附件响应；HTML 页面输出内联资源后的单文件。"""
    if version.content_type == "html":
        if not version.bundle_id or not version.html_entry_path:
            raise KnowledgeNotFound("页面没有可下载内容")
        html = render_html_with_inlined_assets(
            db, version.bundle_id, version.html_entry_path, theme="light"
        )
        body = html.encode("utf-8")
        media_type = "text/html; charset=utf-8"
        suffix = ".html"
    else:
        body = (version.markdown_content or "").encode("utf-8")
        media_type = "text/markdown; charset=utf-8"
        suffix = ".md"
    return Response(
        content=body,
        media_type=media_type,
        headers={
            "Content-Disposition": _disposition(page.title, suffix),
            "X-Content-Type-Options": "nosniff",
        },
    )
