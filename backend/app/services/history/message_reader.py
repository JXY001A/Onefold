"""按会话读取消息，供前端渲染历史（含工具步骤）。

工具行的正文动辄几千字且以标签开头，这里只回审计表里的短文案与成败，
供前端画一行痕迹；老会话没有 data_json 时从正文里还原标题与链接兜底。
"""

import html
import json
import re
from pathlib import PurePosixPath

from sqlalchemy import select

from ...db import SessionLocal
from ...models import Conversation, KnowledgePageVersion, Message, Run, ToolCall
from ..files.refs import attachment_file_ref, build_file_ref
from ..sandbox import workspace
from ..sandbox.path_safety import PathSafetyError

# 老会话没有 data_json：从工具正文里还原标题与链接，否则侧栏只剩一段正文碎片（格式见 tools/web.py）
_HEAD = re.compile(r"^\[(\d+)\]\s*([^\n]+)")
_SOURCE = re.compile(r'<external_content source="([^"]*)"')
_FETCH_TITLE = re.compile(r"^标题：(.+)$", re.MULTILINE)
# 侧栏简介长度上限（与 tools/web.py 的 BRIEF_CHARS 保持一致）
SNIPPET_MAX = 120
_WORKSPACE_PATH = re.compile(r"/workspace/[^\s`'\"<>，。；：)）\]\[（(]+")


def _plain(text: str) -> str:
    """正文压成一行：去掉行首 > / # 标记与页内层级符（与 tools/web.py 的 _clean 一致）。"""
    lines = [ln.strip().lstrip(">#").strip() for ln in text.splitlines()]
    return re.sub(r"\s*>\s*", " ", " ".join(" ".join(lines).split())).strip()


def _split_meta(head: str) -> tuple[str, str, str]:
    """「标题（站点 · 日期）」拆成三段；没有括号就整串当标题。"""
    m = re.match(r"(.+?)（(.+)）$", head)
    if not m:
        return head, "", ""
    parts = [x.strip() for x in m.group(2).split("·")]
    return m.group(1).strip(), parts[0], parts[1] if len(parts) > 1 else ""


def _parse_tool_text(text: str, name: str | None) -> dict | None:
    """从工具正文还原命中列表（老会话兜底，链接必须可点）。"""
    if not text:
        return None
    src = _SOURCE.search(text)
    url = html.unescape(src.group(1)) if src else ""
    if name == "fetch_url":
        if not url:
            return None
        m = _FETCH_TITLE.search(text)
        title = m.group(1).strip() if m else ""
        return {"kind": "fetch", "url": url, "title": title or url, "chars": len(_plain(text))}
    items = []
    for block in re.split(r"\n\n(?=\[\d+\])", text):
        head = _HEAD.match(block.strip())
        if not head:
            continue
        title, site, date = _split_meta(head.group(2).strip())
        hit = _SOURCE.search(block)
        rest = block[hit.end() :] if hit else ""
        items.append(
            {
                "title": title,
                "url": html.unescape(hit.group(1)) if hit else "",
                "site": site,
                "date": date,
                "snippet": _plain(rest)[:SNIPPET_MAX],
            }
        )
    return {"kind": "search", "items": items} if items else None


def _attach_legacy_files(conversation_id: str, tool_name: str | None, tool_data: dict | None, text: str) -> dict | None:
    """旧会话的 write_file 结果没有 files：从 path/bytes 或正文补一个 FileRef。"""
    if tool_data and tool_data.get("files"):
        return tool_data
    path = str((tool_data or {}).get("path") or "")
    size = int((tool_data or {}).get("bytes") or 0)
    if not path or not path.startswith("/workspace/"):
        match = re.match(r"^已写入 (/workspace/.+?)（(\d+) bytes）", text or "")
        if not match:
            return tool_data
        path, size = match.group(1), int(match.group(2))
    if tool_name != "write_file":
        return tool_data
    try:
        ref = build_file_ref(conversation_id, path, size, op="modified", tool_name=tool_name)
    except ValueError:
        return tool_data
    data = dict(tool_data or {})
    data["files"] = [ref]
    return data


def _workspace_file_refs(owner_key: str | None, conversation_id: str, text: str) -> list[dict]:
    """旧消息没有 files：把正文中实际存在的 /workspace 路径补成 FileRef。"""
    if not owner_key or not text:
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for raw in _WORKSPACE_PATH.findall(text):
        path = raw.rstrip(".,;:!?")
        if path in seen or ".onefold" in PurePosixPath(path).parts:
            continue
        try:
            resolved = workspace.resolve(owner_key, conversation_id, frozenset(), path)
            if not resolved.parts:
                continue
            target = resolved.root
            for part in resolved.parts:
                target = target / part
                if target.is_symlink():
                    raise PathSafetyError("符号链接")
            if not target.is_file():
                continue
            ref = build_file_ref(
                conversation_id, path, target.stat().st_size, op="modified", tool_name="workspace"
            )
        except (PathSafetyError, OSError, ValueError):
            continue
        seen.add(path)
        out.append(ref)
        if len(out) >= 5:
            break
    return out


def load_conversation_messages(conversation_id: str, limit: int = 1000) -> list[dict]:
    """按会话读取消息（含工具步骤），取最近 limit 条后转正序，供前端渲染历史。

    归属校验由调用方先做（本函数只负责取数）。
    """
    # 延迟导入：attachments.store 依赖 sandbox.workspace，而 workspace 依赖本包门面，顶层导入会成环
    from ..attachments.store import attachments_for_runs

    db = SessionLocal()
    try:
        stmt = (
            select(
                Message,
                ToolCall.status,
                ToolCall.result_summary,
                ToolCall.data_json,
                Run.turn_no,
            )
            .join(Run, Message.run_id == Run.id)
            # 审计行与消息行靠 (run_id, call_id) 对齐；审计写失败时为空，前端退化为只显示工具名
            .outerjoin(
                ToolCall,
                (ToolCall.run_id == Message.run_id)
                & (ToolCall.llm_call_id == Message.tool_call_id),
            )
            .where(Run.conversation_id == conversation_id)
            .order_by(Message.created_at.desc(), Message.seq.desc())
            # 多取一行判断是否发生截断；截断时不能把最早一轮切成半轮
            .limit(limit + 1)
        )
        rows = list(db.execute(stmt))
        if len(rows) > limit:
            rows = rows[:limit]
            oldest_run_id = rows[-1][0].run_id
            oldest_rows = [row for row in rows if row[0].run_id == oldest_run_id]
            # 每轮以 user 消息开头；缺少 user 说明这一轮被截断，整轮丢弃
            if not any(row[0].role == "user" for row in oldest_rows):
                rows = [row for row in rows if row[0].run_id != oldest_run_id]
        owner_key = db.scalar(
            select(Conversation.owner_key).where(Conversation.id == conversation_id)
        )
        run_ids = [r.run_id for r, *_rest in rows if r.run_id]
        attachments_by_run = attachments_for_runs(db, conversation_id, run_ids)
    finally:
        db.close()

    out: list[dict] = []
    for r, status, summary, data_json, turn_no in reversed(rows):
        row: dict = {
            "role": r.role,
            "content": "" if r.role == "tool" else r.content,
            "created_at": r.created_at.isoformat(),
            # 轮次身份供前端轮次锚点与上下文时间线联动使用
            "run_id": r.run_id,
            "turn_no": turn_no,
        }
        if r.role == "tool":
            row["tool_call_id"] = r.tool_call_id
            row["tool_name"] = r.tool_name
            row["summary"] = summary or ""
            row["tool_ok"] = None if status is None else status == "ok"
            # 结构化结果（搜索命中的标题/链接/简介），供前端侧栏展示
            try:
                row["tool_data"] = json.loads(data_json) if data_json else None
            except ValueError:
                row["tool_data"] = None
            if not row["tool_data"]:
                row["tool_data"] = _parse_tool_text(r.content or "", r.tool_name)
            row["tool_data"] = _attach_legacy_files(
                conversation_id, r.tool_name, row["tool_data"], r.content or ""
            )
        else:
            if r.tool_calls_json:
                # 库里存的是 OpenAI 原始结构，前端只需要 name/arguments
                row["tool_calls"] = [
                    {
                        "id": c.get("id"),
                        "name": (c.get("function") or {}).get("name"),
                        "arguments": (c.get("function") or {}).get("arguments"),
                    }
                    for c in json.loads(r.tool_calls_json)
                ]
            if r.role == "user":
                attachments = attachments_by_run.get(r.run_id or "", [])
                if attachments:
                    row["files"] = [attachment_file_ref(item) for item in attachments]
            if r.role == "assistant":
                files = _workspace_file_refs(owner_key, conversation_id, r.content or "")
                if files:
                    row["files"] = files
        if r.role == "assistant" and r.citations_json:
            try:
                row["citations"] = json.loads(r.citations_json)
            except ValueError:
                row["citations"] = []
        out.append(row)

    # 草稿回执以版本表当前状态为准，避免发布/放弃后历史会话仍显示“待确认”
    draft_version_ids: set[str] = set()
    for row in out:
        data = row.get("tool_data")
        if (
            isinstance(data, dict)
            and data.get("kind") == "knowledge_page_draft"
            and data.get("version_id")
        ):
            draft_version_ids.add(str(data["version_id"]))
    if draft_version_ids:
        with SessionLocal() as db:
            statuses = dict(
                db.execute(
                    select(KnowledgePageVersion.id, KnowledgePageVersion.status).where(
                        KnowledgePageVersion.id.in_(draft_version_ids)
                    )
                ).all()
            )
        for row in out:
            data = row.get("tool_data")
            if not isinstance(data, dict) or data.get("kind") != "knowledge_page_draft":
                continue
            status = statuses.get(str(data.get("version_id") or ""))
            if status:
                data["version_status"] = status
    return out