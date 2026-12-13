"""上下文快照读写：写入失败不影响聊天，读取只返回归属明确的 Run。"""

import copy
import json
import logging
from uuid import uuid4

from sqlalchemy import select

from ...db import SessionLocal
from ...models import ContextSnapshot, Run, as_utc
from .context_view import assistant_category, merge_category, normalize_payload, tool_timing

logger = logging.getLogger(__name__)
MAX_STEPS = 12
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


def recent_runs(db, conversation_id: str) -> list[dict]:
    """会话全部 Run 的本轮增量；图表和顶部累计共用同一口径。"""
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
    for run in runs:
        rows = grouped.get(run.id, [])
        last = rows[-1] if rows else None
        delta_categories = []
        if last is not None:
            payload = normalize_payload(last.payload_json, db)
            assistant = assistant_category(db, run.id)
            if assistant:
                merge_category(payload, assistant)
            delta_categories = _delta_categories(payload, run.id, run.id == first_id)
        duration_ms = None
        if run.started_at and run.ended_at:
            duration_ms = int((as_utc(run.ended_at) - as_utc(run.started_at)).total_seconds() * 1000)
        result.append({
            "run_id": run.id,
            "turn_no": run.turn_no,
            "steps": len(rows),
            "duration_ms": duration_ms,
            "delta_categories": delta_categories,
            "delta_tokens": sum(item["tokens"] for item in delta_categories),
            "has_snapshot": bool(rows),
        })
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
    for run in runs:
        rows = grouped.get(run.id, [])
        last = rows[-1] if rows else None
        if last is None:
            continue
        payload = normalize_payload(last.payload_json, db)
        assistant = assistant_category(db, run.id)
        if assistant:
            merge_category(payload, assistant)
        for section in _delta_sections(payload, run.id, run.id == first_id):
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
