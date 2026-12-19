"""上下文快照的条目构造：system、tools、RAG 与基础字段。"""

import json
import re
from hashlib import sha256

from app.services.history.history_summary import estimate_tokens

PREVIEW_CHARS = 800
# 工具数量增长后，一次完整会话的工具调用+结果可达 50+ 条，留出余量避免最后注册的工具被截断
MAX_ITEMS = 64

LABELS = {
    "system": "系统提示词",
    "tools": "工具定义",
    "history": "历史消息",
    "memory": "记忆",
    "rag": "RAG 片段",
    "skill": "技能注入",
    "status": "状态栏",
    "current_query": "当前问题",
    "tool_results": "工具结果",
}


def digest(text: str) -> str:
    return sha256(text.encode("utf-8")).hexdigest()[:16]


def preview(text: str) -> str:
    value = " ".join((text or "").split())
    return value if len(value) <= PREVIEW_CHARS else value[:PREVIEW_CHARS] + "…"


def item(
    item_id: str,
    type_: str,
    title: str,
    text: str,
    precision: str,
    source: dict,
    *,
    content: str | None = None,
) -> dict:
    value = {
        "id": item_id,
        "type": type_,
        "title": title,
        "tokens": estimate_tokens(text),
        "chars": len(text),
        "preview": preview(text),
        "precision": precision,
        "source": source,
    }
    if content is not None:
        value["content"] = content
    return value


def note_kind(message: dict) -> str:
    kind = str(message.get("_kind") or "")
    if kind:
        return kind
    match = re.search(r'<system_context kind="([^"]+)"', message.get("content") or "")
    return match.group(1) if match else ""


def system_items(messages: list[dict]) -> list[dict]:
    text = next(
        (m.get("content") or "" for m in messages if m.get("role") == "system"), ""
    )
    if not text:
        return []
    return [
        item(
            "system:0",
            "system",
            "系统提示词",
            text,
            "exact",
            {"type": "system_prompt", "hash": digest(text)},
            content=text,
        )
    ]


def tool_items(tools: list[dict]) -> list[dict]:
    out: list[dict] = []
    for index, tool in enumerate(tools[:MAX_ITEMS]):
        fn = tool.get("function") or {}
        name = str(fn.get("name") or f"tool-{index}")
        text = json.dumps(tool, ensure_ascii=False, sort_keys=True)
        out.append(
            item(
                f"tool:{name}",
                "tool",
                name,
                text,
                "exact",
                {"type": "tool", "name": name, "hash": digest(text)},
                content=text,
            )
        )
    return out


def rag_items(chunks: list[dict]) -> list[dict]:
    out: list[dict] = []
    for index, chunk in enumerate(chunks[:MAX_ITEMS]):
        cid = str(chunk.get("id") or f"c{index + 1}")
        title = str(chunk.get("filename") or "文档")
        if chunk.get("page"):
            title += f" p.{chunk['page']}"
        out.append(
            item(
                f"rag:{cid}",
                "chunk",
                f"{cid} · {title}",
                str(chunk.get("text") or ""),
                "ref",
                {
                    "type": "chunk",
                    "chunk_id": chunk.get("chunk_id"),
                    "document_id": chunk.get("document_id"),
                    "filename": chunk.get("filename"),
                    "page": chunk.get("page"),
                },
            )
        )
    return out
