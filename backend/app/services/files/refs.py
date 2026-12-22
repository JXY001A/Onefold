"""统一 FileRef 构造：消息组件与右侧预览 tab 共用同一份文件描述。"""

from __future__ import annotations

import mimetypes
from pathlib import PurePosixPath
from urllib.parse import quote

_IMAGE_EXT = {"png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg"}
_CODE_EXT = {
    "py", "js", "jsx", "ts", "tsx", "json", "yaml", "yml", "sh", "bash",
    "css", "scss", "less", "sql", "java", "go", "rs", "c", "cpp", "h",
    "hpp", "rb", "php", "vue", "svelte", "toml", "ini", "xml", "dockerfile",
    "mjs", "cjs",
}
_TEXT_EXT = {"txt", "log", "csv", "tsv", "conf", "env"}


def _ext(name: str) -> str:
    return PurePosixPath(name or "").suffix.lower().lstrip(".")


def preview_kind(name: str, mime: str | None = None) -> str:
    """根据扩展名优先判断预览类型，MIME 只作兜底。"""
    ext = _ext(name)
    mime = (mime or "").lower()
    if ext == "pdf" or mime == "application/pdf":
        return "pdf"
    if ext in ("html", "htm") or mime == "text/html":
        return "html"
    if ext in ("md", "markdown") or mime == "text/markdown":
        return "markdown"
    if ext in _IMAGE_EXT or mime.startswith("image/"):
        return "image"
    if ext in _CODE_EXT or mime in (
        "application/json", "application/javascript", "text/javascript",
        "text/css", "application/xml", "text/xml",
    ):
        return "code"
    if ext in _TEXT_EXT or mime.startswith("text/"):
        return "text"
    return "other"


def build_file_ref(
    conversation_id: str,
    virtual_path: str,
    size: int,
    *,
    op: str = "created",
    tool_name: str | None = None,
) -> dict:
    """从 /workspace 虚拟路径构造前端可消费的 FileRef。"""
    path = str(virtual_path or "")
    if not path.startswith("/workspace/"):
        raise ValueError("只能为 /workspace 文件生成 FileRef")
    rel = path[len("/workspace/"):]
    # 取虚拟路径最后一段作为展示文件名：/workspace/reports/sales.csv → sales.csv。
    # PurePosixPath 是纯字符串的 POSIX 路径解析器（只看字符串、不读磁盘）：
    # 固定按 "/" 分隔、不受宿主 OS 影响；.name → "sales.csv"，.suffix → ".csv"
    name = PurePosixPath(path).name
    mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
    encoded_cid = quote(conversation_id, safe="")
    encoded_rel = quote(rel, safe="/")
    base = f"/api/conversations/{encoded_cid}/workspace/{encoded_rel}"
    return {
        "id": f"workspace:{conversation_id}:{path}",
        "source": "workspace",
        "conversation_id": conversation_id,
        "path": path,
        "name": name,
        "mime": mime,
        "size": int(size),
        "preview_kind": preview_kind(name, mime),
        "preview_url": f"{base}?inline=1",
        "download_url": f"{base}?download=1",
        "capabilities": ["preview", "download"],
        "op": op,
        **({"tool_name": tool_name} if tool_name else {}),
    }


def artifact_file_ref(artifact: dict) -> dict:
    """把 artifact 序列化结果适配成统一 FileRef。"""
    name = str(artifact.get("name") or "文件")
    mime = str(artifact.get("mime") or mimetypes.guess_type(name)[0] or "application/octet-stream")
    return {
        "id": str(artifact.get("id") or ""),
        "source": "artifact",
        "name": name,
        "mime": mime,
        "size": int(artifact.get("size") or 0),
        "preview_kind": artifact.get("preview_kind") or preview_kind(name, mime),
        "preview_url": str(artifact.get("preview_url") or ""),
        "download_url": str(artifact.get("download_url") or ""),
        "capabilities": ["preview", "download"],
        "op": "created",
    }


def attachment_file_ref(attachment) -> dict:
    """把 Attachment 行适配成前端 FileRef（预览走附件接口，不依赖 workspace 绑定）。"""
    name = str(getattr(attachment, "filename", None) or "文件")
    mime = str(getattr(attachment, "mime", None) or mimetypes.guess_type(name)[0] or "application/octet-stream")
    aid = str(getattr(attachment, "id", "") or "")
    return {
        "id": f"attachment:{aid}",
        "source": "attachment",
        "conversation_id": getattr(attachment, "conversation_id", None),
        "path": getattr(attachment, "workspace_path", None),
        "name": name,
        "mime": mime,
        "size": int(getattr(attachment, "size", 0) or 0),
        "preview_kind": preview_kind(name, mime),
        "preview_url": f"/api/attachments/{aid}/content?inline=1",
        "download_url": f"/api/attachments/{aid}/content?download=1",
        "capabilities": ["preview", "download"],
        "op": "created",
    }
