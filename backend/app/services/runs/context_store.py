"""上下文快照读写：写入失败不影响聊天，读取只返回归属明确的 Run。"""

import copy
import json
import logging
import re
from uuid import uuid4

from sqlalchemy import select

from ...config import settings
from ...db import SessionLocal
from ...models import ContextSnapshot, ConversationSummary, Run, as_utc
from ..history.history_summary import estimate_tokens
from .context_view import load_context_payload, tool_timing

logger = logging.getLogger(__name__)
MAX_STEPS = settings.agent_max_steps
def _model_of(run: Run) -> str:
    try:
        spec = json.loads(run.spec_json or "{}")
        return str(spec.get("model") or "")
    except ValueError:
        return ""


def save_context_snapshots(run_id: str, steps: list[dict] | None) -> None:
    """批量写入；任何异常只记录，不影响已完成的一轮对话。"""
    if not steps:
        return
    db = SessionLocal()
    try:
        run = db.get(Run, run_id)
        if run is None or not run.conversation_id:
            return
        rows = []
        seen: set[int] = set()
        for payload in steps[:MAX_STEPS]:
            try:
                step_no = int(payload.get("step"))
            except (TypeError, ValueError):
                continue
            if step_no in seen:
                continue
            seen.add(step_no)
            usage = payload.get("usage") or {}
            raw = json.dumps(payload, ensure_ascii=False)
            rows.append(
                ContextSnapshot(
                    id=str(uuid4()),
                    run_id=run_id,
                    conversation_id=run.conversation_id,
                    owner_key=run.owner_key or "",
                    turn_no=run.turn_no,
                    step_no=step_no,
                    model=_model_of(run),
                    tokens_in=int(usage.get("prompt_tokens") or 0),
                    tokens_out=int(usage.get("completion_tokens") or 0),
                    cache_hit_tokens=usage.get("cache_hit_tokens"),
                    cache_miss_tokens=usage.get("cache_miss_tokens"),
                    estimated=bool(usage.get("estimated")),
                    payload_version=int(payload.get("version") or 1),
                    payload_json=payload,
                    size_bytes=len(raw.encode("utf-8")),
                    truncated=bool(payload.get("truncated")),
                )
            )
        if rows:
            db.add_all(rows)
            db.commit()
    except Exception:
        db.rollback()
        logger.exception("save context snapshots failed: run=%s", run_id)
    finally:
        db.close()


DELTA_ORDER = (
    "system", "tools", "user_messages", "assistant_messages", "tool_results",
    "rag", "skill", "memory", "conversation_summary", "status",
)


def _delta_sections(payload: dict, run_id: str, first: bool) -> list[dict]:
    """本轮真正新增的分类与条目；历史工具结果不归到当前轮。"""
    sections = []
    for category in payload.get("categories") or []:
        key = str(category.get("key") or "")
        if not first and key not in {"user_messages", "assistant_messages", "tool_results"}:
            continue
        items = category.get("items") or []
        if not first:
            if key == "user_messages":
                items = [item for item in items if str(item.get("id") or "").startswith("current_query:")]
            elif key == "assistant_messages":
                items = [item for item in items if str(item.get("id") or "").startswith("assistant:")]
            elif key == "tool_results":
                items = [
                    item for item in items
                    if not (item.get("source") or {}).get("run_id")
                    or (item.get("source") or {}).get("run_id") == run_id
                ]
        tokens = sum(int(item.get("tokens") or 0) for item in items)
        if tokens > 0:
            sections.append({
                "key": key,
                "label": category.get("label") or key,
                "tokens": tokens,
                "items": items,
            })
    return sections


def _delta_categories(payload: dict, run_id: str, first: bool) -> list[dict]:
    return [
        {"key": item["key"], "label": item["label"], "tokens": item["tokens"]}
        for item in _delta_sections(payload, run_id, first)
    ]


def _window_categories(payload: dict) -> list[dict]:
    """当前轮真实窗口的分类汇总（已按实际 prompt_tokens 缩放）。"""
    out: list[dict] = []
    for category in payload.get("categories") or []:
        tokens = int(category.get("tokens") or 0)
        if tokens <= 0:
            continue
        key = str(category.get("key") or "")
        out.append({
            "key": key,
            "label": category.get("label") or key,
            "tokens": tokens,
        })
    return out


SUMMARY_RANGE_RE = re.compile(r"\[第\s*(\d+)\s*[-–—~]\s*(\d+)\s*轮\]")


def _summary_category_items(payload: dict) -> list[dict]:
    for category in payload.get("categories") or []:
        if str(category.get("key") or "") == "conversation_summary":
            return list(category.get("items") or [])
    return []


def _applied_summaries(payload: dict) -> list[dict]:
    """从快照里提取本轮实际注入的会话摘要元数据（用于标注压缩生效轮次）。

    新快照带 structured summaries；历史旧快照没有元数据时降级解析摘要正文里的
    「[第 X-Y 轮]」区间，保证旧会话也能看到压缩时间点。
    """
    seen: set[str] = set()
    out: list[dict] = []
    categories = payload.get("categories") or []
    items = _summary_category_items(payload)
    category_tokens = 0
    for category in categories:
        if str(category.get("key") or "") == "conversation_summary":
            category_tokens = int(category.get("tokens") or 0)
            break
    for item in items:
        summaries = (item.get("source") or {}).get("summaries") or []
        if summaries:
            for meta in summaries:
                if not isinstance(meta, dict):
                    continue
                summary_id = str(meta.get("summary_id") or meta.get("id") or "")
                if not summary_id or summary_id in seen:
                    continue
                seen.add(summary_id)
                out.append({
                    "summary_id": summary_id,
                    "from_turn_no": int(meta.get("from_turn_no") or 0),
                    "to_turn_no": int(meta.get("to_turn_no") or 0),
                    "summary_tokens": int(meta.get("summary_tokens") or 0),
                    "source_tokens": int(meta.get("source_tokens") or 0),
                    "summary_text": str(meta.get("summary_text") or item.get("content") or ""),
                    "_item_id": str(item.get("id") or ""),
                })
            continue
        # 兼容旧快照：从摘要正文中解析轮次区间
        text = str(item.get("content") or item.get("preview") or "")
        ranges = SUMMARY_RANGE_RE.findall(text)
        for index, (start, end) in enumerate(ranges):
            summary_id = f"legacy:{start}-{end}"
            if summary_id in seen:
                continue
            seen.add(summary_id)
            out.append({
                "summary_id": summary_id,
                "from_turn_no": int(start),
                "to_turn_no": int(end),
                # 旧快照无法拆分多条摘要 token，首条取分类总量，其余记 0
                "summary_tokens": category_tokens if index == 0 else 0,
                "source_tokens": 0,
                "summary_text": text,
                "_item_id": str(item.get("id") or ""),
            })
    return out


def _public_summary_meta(meta: dict, *, pending: bool = False) -> dict:
    out = {key: value for key, value in meta.items() if key not in ("summary_text", "_item_id")}
    if pending:
        out["pending"] = True
    return out


def _pending_summary_rows(
    db,
    conversation_id: str,
    seen_ids: set[str],
    seen_ranges: set[tuple[int, int]],
) -> list[ConversationSummary]:
    """已生成摘要但尚未进入任何轮次快照的压缩记录（等待下一轮生效）。"""
    rows = list(
        db.execute(
            select(ConversationSummary)
            .where(
                ConversationSummary.conversation_id == conversation_id,
                ConversationSummary.owner_key != "",
                ConversationSummary.status == "active",
            )
            .order_by(ConversationSummary.from_turn_no)
        ).scalars()
    )
    return [
        row
        for row in rows
        if row.id not in seen_ids and (row.from_turn_no, row.to_turn_no) not in seen_ranges
    ]


def recent_runs(db, conversation_id: str) -> list[dict]:
    """会话全部 Run：真实窗口统计 + 本轮增量统计。"""
    runs = list(
        db.execute(
            select(Run)
            .where(Run.conversation_id == conversation_id)
            .order_by(Run.turn_no.desc())
        ).scalars()
    )
    if not runs:
        return []
    snapshots = list(
        db.execute(
            select(ContextSnapshot)
            .where(ContextSnapshot.run_id.in_([run.id for run in runs]))
            .order_by(ContextSnapshot.run_id, ContextSnapshot.step_no)
        ).scalars()
    )
    grouped: dict[str, list[ContextSnapshot]] = {}
    for snapshot in snapshots:
        grouped.setdefault(snapshot.run_id, []).append(snapshot)
    first_id = runs[-1].id
    result = []
    summaries_by_run: dict[str, list[dict]] = {}
    for run in runs:
        rows = grouped.get(run.id, [])
        last = rows[-1] if rows else None
        delta_categories: list[dict] = []
        window_categories: list[dict] = []
        window_tokens = 0
        window_cache_hit_tokens: int | None = None
        window_cache_miss_tokens: int | None = None
        window_estimated = False
        window_truncated = False
        applied_summaries: list[dict] = []
        if last is not None:
            payload = load_context_payload(db, run, last.payload_json, last.step_no)
            delta_categories = _delta_categories(payload, run.id, run.id == first_id)
            window_categories = _window_categories(payload)
            window_tokens = int(last.tokens_in or 0) or sum(
                int(item.get("tokens") or 0) for item in window_categories
            )
            window_cache_hit_tokens = last.cache_hit_tokens
            window_cache_miss_tokens = last.cache_miss_tokens
            window_estimated = bool(last.estimated)
            window_truncated = bool(last.truncated)
            applied_summaries = _applied_summaries(payload)
        duration_ms = None
        if run.started_at and run.ended_at:
            duration_ms = int((as_utc(run.ended_at) - as_utc(run.started_at)).total_seconds() * 1000)
        summaries_by_run[run.id] = applied_summaries
        result.append({
            "run_id": run.id,
            "turn_no": run.turn_no,
            "steps": len(rows),
            "duration_ms": duration_ms,
            "delta_categories": delta_categories,
            "delta_tokens": sum(item["tokens"] for item in delta_categories),
            "window_tokens": window_tokens,
            "window_categories": window_categories,
            "window_cache_hit_tokens": window_cache_hit_tokens,
            "window_cache_miss_tokens": window_cache_miss_tokens,
            "window_estimated": window_estimated,
            "window_truncated": window_truncated,
            "compressions": [],
            "has_snapshot": bool(rows),
        })

    # 按时间正序比较摘要集合：某轮首次出现的新摘要即压缩在该轮真实生效
    seen_summary_ids: set[str] = set()
    seen_summary_ranges: set[tuple[int, int]] = set()
    for entry in reversed(result):
        applied = summaries_by_run.get(entry["run_id"], [])
        fresh = [item for item in applied if item["summary_id"] not in seen_summary_ids]
        for item in applied:
            seen_summary_ids.add(item["summary_id"])
            seen_summary_ranges.add((int(item["from_turn_no"]), int(item["to_turn_no"])))
        if fresh:
            summary_tokens = sum(item["summary_tokens"] for item in fresh)
            if summary_tokens > 0:
                entry["delta_categories"].append({
                    "key": "conversation_summary",
                    "label": "会话摘要",
                    "tokens": summary_tokens,
                })
                entry["delta_tokens"] += summary_tokens
        entry["compressions"] = [_public_summary_meta(item) for item in fresh]

    # 刚刚压缩完但下一轮尚未发生的摘要，先挂到最新一轮并标记待生效，避免时间线看不到压缩
    pending_rows = _pending_summary_rows(db, conversation_id, seen_summary_ids, seen_summary_ranges)
    if pending_rows and result:
        latest_entry = result[0]
        pending_meta = [
            {
                "summary_id": row.id,
                "from_turn_no": row.from_turn_no,
                "to_turn_no": row.to_turn_no,
                "summary_tokens": int(row.summary_tokens or 0) or estimate_tokens(row.summary),
                "source_tokens": int(row.source_tokens or 0),
            }
            for row in pending_rows
        ]
        latest_entry["compressions"].extend(
            _public_summary_meta(item, pending=True) for item in pending_meta
        )
        summary_tokens = sum(item["summary_tokens"] for item in pending_meta)
        if summary_tokens > 0:
            latest_entry["delta_categories"].append({
                "key": "conversation_summary",
                "label": "会话摘要",
                "tokens": summary_tokens,
            })
            latest_entry["delta_tokens"] += summary_tokens
    return result


def cumulative_context(db, selected_run: Run) -> list[dict]:
    """第 1 轮到所选轮次的所有新增内容汇总，每条内容只出现一次。"""
    runs = list(
        db.execute(
            select(Run)
            .where(
                Run.conversation_id == selected_run.conversation_id,
                Run.turn_no <= selected_run.turn_no,
            )
            .order_by(Run.turn_no)
        ).scalars()
    )
    if not runs:
        return []
    snapshots = list(
        db.execute(
            select(ContextSnapshot)
            .where(ContextSnapshot.run_id.in_([run.id for run in runs]))
            .order_by(ContextSnapshot.run_id, ContextSnapshot.step_no)
        ).scalars()
    )
    grouped: dict[str, list[ContextSnapshot]] = {}
    for snapshot in snapshots:
        grouped.setdefault(snapshot.run_id, []).append(snapshot)
    first_id = runs[0].id
    totals: dict[str, dict] = {}
    seen_summary_ids: set[str] = set()
    seen_summary_ranges: set[tuple[int, int]] = set()
    latest_run_ref: tuple[Run, ContextSnapshot] | None = None
    for run in runs:
        rows = grouped.get(run.id, [])
        last = rows[-1] if rows else None
        if last is None:
            continue
        latest_run_ref = (run, last)
        payload = load_context_payload(db, run, last.payload_json, last.step_no)
        for section in _delta_sections(payload, run.id, run.id == first_id):
            # 摘要单独按“首次出现”累计，避免每轮重复注入旧摘要时重复计数
            if section["key"] == "conversation_summary":
                continue
            entry = totals.setdefault(section["key"], {
                "key": section["key"],
                "label": "累计工具结果" if section["key"] == "tool_results" else section["label"],
                "tokens": 0,
                "pct": 0,
                "items": [],
            })
            for raw in section["items"]:
                item = copy.deepcopy(raw)
                original_id = str(item.get("id") or "")
                item["round_no"] = run.turn_no
                item["detail_run_id"] = run.id
                item["detail_step"] = last.step_no
                item["detail_item_id"] = original_id
                item["id"] = f"r{run.turn_no}:{original_id}"
                item["title"] = f"第 {run.turn_no} 轮 · {item.get('title') or original_id}"
                if item.get("type") == "tool_result":
                    timing = tool_timing(db, run, item)
                    if timing:
                        item.update(timing)
                entry["items"].append(item)
                entry["tokens"] += int(item.get("tokens") or 0)
        # 压缩摘要作为独立变化项进入累计浏览器，点击可回源到对应快照条目
        applied = _applied_summaries(payload)
        fresh = [item for item in applied if item["summary_id"] not in seen_summary_ids]
        for meta in applied:
            seen_summary_ids.add(meta["summary_id"])
            seen_summary_ranges.add((int(meta["from_turn_no"]), int(meta["to_turn_no"])))
        for meta in fresh:
            text = str(meta.get("summary_text") or "")
            tokens = int(meta.get("summary_tokens") or 0) or estimate_tokens(text)
            entry = totals.setdefault("conversation_summary", {
                "key": "conversation_summary",
                "label": "会话摘要",
                "tokens": 0,
                "pct": 0,
                "items": [],
            })
            original_id = str(meta.get("_item_id") or f"conversation_summary:{meta['summary_id']}")
            entry["items"].append({
                "id": f"r{run.turn_no}:summary:{meta['summary_id']}",
                "type": "conversation_summary",
                "title": (
                    f"第 {run.turn_no} 轮 · 压缩摘要"
                    f"（第 {meta['from_turn_no']}-{meta['to_turn_no']} 轮）"
                ),
                "tokens": tokens,
                "chars": len(text),
                "preview": " ".join(text.split())[:800],
                "precision": "preview",
                "source": {
                    "type": "conversation_summary",
                    "summary_id": meta["summary_id"],
                    "run_id": run.id,
                },
                "content": text,
                "round_no": run.turn_no,
                "detail_run_id": run.id,
                "detail_step": last.step_no,
                "detail_item_id": original_id,
            })
            entry["tokens"] += tokens
    # 未进入任何快照的待生效摘要也展示到浏览器，避免刚压缩完看不到内容
    pending_rows = _pending_summary_rows(
        db, selected_run.conversation_id, seen_summary_ids, seen_summary_ranges
    )
    if pending_rows and latest_run_ref is not None:
        run, last = latest_run_ref
        for row in pending_rows:
            text = str(row.summary or "")
            tokens = int(row.summary_tokens or 0) or estimate_tokens(text)
            entry = totals.setdefault("conversation_summary", {
                "key": "conversation_summary",
                "label": "会话摘要",
                "tokens": 0,
                "pct": 0,
                "items": [],
            })
            entry["items"].append({
                "id": f"pending:summary:{row.id}",
                "type": "conversation_summary",
                "title": (
                    f"第 {run.turn_no} 轮 · 压缩摘要"
                    f"（第 {row.from_turn_no}-{row.to_turn_no} 轮，待生效）"
                ),
                "tokens": tokens,
                "chars": len(text),
                "preview": " ".join(text.split())[:800],
                "precision": "preview",
                "source": {
                    "type": "conversation_summary",
                    "summary_id": row.id,
                    "pending": True,
                    "run_id": run.id,
                },
                "content": text,
                "round_no": run.turn_no,
            })
            entry["tokens"] += tokens
    ordered = [totals[key] for key in DELTA_ORDER if key in totals]
    ordered += [item for key, item in totals.items() if key not in DELTA_ORDER]
    return ordered


def load_snapshots(db, run_id: str) -> list[ContextSnapshot]:
    return list(
        db.execute(
            select(ContextSnapshot)
            .where(ContextSnapshot.run_id == run_id)
            .order_by(ContextSnapshot.step_no)
        ).scalars()
    )
