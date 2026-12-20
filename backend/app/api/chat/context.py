"""会话面板上下文快照：轮次摘要、步骤明细与条目回源。"""

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Chunk, Document, Message, Run
from ...config import settings
from ...services.documents.knowledge_access import PUBLIC_KB_ID
from ...services.history import conversation_owned_by
from ...services.runs.context_store import cumulative_context, load_snapshots, recent_runs
from ...services.runs.context_view import load_context_payload, timing_of, tool_timing
from ...services.runs.lab_runs import owned_run, spec_of
from ..core.deps import Principal, current_principal

router = APIRouter()


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"

# 这些条目由提示词动态生成，正文只存在于快照里，不存在可回源的消息/文档
_SNAPSHOT_NOTES = {"tool_notes", "trim_notice", "note", "conversation_summary"}

def _run_info(run: Run, model: str) -> dict:
    return {
        "id": run.id,
        "turn_no": run.turn_no,
        "model": model or spec_of(run).get("model") or "",
        "started_at": run.started_at.isoformat() if run.started_at else None,
    }


def _step_summary(db, run: Run, snapshot, elapsed_ms: int = 0) -> dict:
    payload = load_context_payload(db, run, snapshot.payload_json, snapshot.step_no)
    categories = payload.get("categories") or []
    return {
        "step": snapshot.step_no,
        "elapsed_ms": elapsed_ms,
        "tokens_in": snapshot.tokens_in,
        "tokens_out": snapshot.tokens_out,
        "cache_hit_tokens": snapshot.cache_hit_tokens,
        "cache_miss_tokens": snapshot.cache_miss_tokens,
        "estimated": snapshot.estimated,
        "truncated": snapshot.truncated,
        "categories": [
            {
                "key": item.get("key"),
                "label": item.get("label"),
                "tokens": item.get("tokens", 0),
                "pct": item.get("pct", 0),
                "item_count": len(item.get("items") or []),
            }
            for item in categories
        ],
    }


def _find_item(payload: dict, item_id: str) -> dict | None:
    for category in payload.get("categories") or []:
        for item in category.get("items") or []:
            if item.get("id") == item_id:
                return item
    if item_id.startswith("system:"):
        for category in payload.get("categories") or []:
            if category.get("key") == "system" and category.get("items"):
                return category["items"][0]
    return None


def _attach_tool_timing(payload: dict, db, run: Run) -> None:
    """把工具耗时挂到条目上，右侧列表可直接在标题后展示。"""
    for category in payload.get("categories") or []:
        for item in category.get("items") or []:
            if item.get("type") != "tool_result":
                continue
            timing = tool_timing(db, run, item)
            if timing:
                item.update(timing)


@router.get("/conversations/{conversation_id}/context/latest", dependencies=[Depends(_no_store)])
def latest_context(
    conversation_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    if not conversation_owned_by(conversation_id, principal.owner_key):
        raise HTTPException(404, "会话不存在")
    runs = recent_runs(db, conversation_id)
    compressions = [
        {
            "applied_run_id": run["run_id"],
            "applied_turn_no": run["turn_no"],
            **item,
        }
        for run in runs
        for item in run.get("compressions") or []
    ]
    # 按压缩覆盖轮次排序并编号：时间线显示“压缩 1 / 压缩 2”
    compressions.sort(
        key=lambda item: (
            int(item.get("from_turn_no") or 0),
            int(item.get("to_turn_no") or 0),
            int(item.get("applied_turn_no") or 0),
        )
    )
    for index, item in enumerate(compressions, 1):
        item["compression_no"] = index
    return {
        "conversation_id": conversation_id,
        "runs": runs,
        "compressions": compressions,
        "latest_run_id": runs[0]["run_id"] if runs else None,
    }


@router.get("/runs/{run_id}/context", dependencies=[Depends(_no_store)])
def run_context(
    run_id: str,
    step: int | None = Query(None, ge=1),
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    run = owned_run(db, run_id, owner_key=principal.owner_key, view_all=False)
    if run is None:
        raise HTTPException(404, "运行不存在")
    snapshots = load_snapshots(db, run_id)
    timing = timing_of(db, run)
    if not snapshots:
        return {
            "run": _run_info(run, ""),
            "steps": [],
            "step": None,
            "timing": timing,
            "window_tokens": settings.model_context_window,
            "compact_ratio": settings.history_compact_ratio,
            "compact_threshold": int(settings.model_context_window * settings.history_compact_ratio),
        }
    selected = next(
        (item for item in snapshots if item.step_no == step), snapshots[-1]
    )
    payload = load_context_payload(db, run, selected.payload_json, selected.step_no)
    _attach_tool_timing(payload, db, run)
    model = snapshots[-1].model
    step_ms = timing["step_model_ms"]
    return {
        "run": _run_info(run, model),
        "steps": [
            _step_summary(db, run, item, step_ms[index] if index < len(step_ms) else 0)
            for index, item in enumerate(snapshots)
        ],
        "step": {
            "step": selected.step_no,
            "elapsed_ms": step_ms[snapshots.index(selected)]
            if snapshots.index(selected) < len(step_ms)
            else 0,
            "tokens_in": selected.tokens_in,
            "tokens_out": selected.tokens_out,
            "cache_hit_tokens": selected.cache_hit_tokens,
            "cache_miss_tokens": selected.cache_miss_tokens,
            "estimated": selected.estimated,
            "truncated": selected.truncated,
            "payload": payload,
        },
        "timing": timing,
        "window_tokens": settings.model_context_window,
        "compact_ratio": settings.history_compact_ratio,
        "compact_threshold": int(settings.model_context_window * settings.history_compact_ratio),
    }


@router.get("/runs/{run_id}/context/cumulative", dependencies=[Depends(_no_store)])
def run_cumulative_context(
    run_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    run = owned_run(db, run_id, owner_key=principal.owner_key, view_all=False)
    if run is None:
        raise HTTPException(404, "运行不存在")
    return {"categories": cumulative_context(db, run)}


@router.get("/runs/{run_id}/context/steps/{step}/items/{item_id}", dependencies=[Depends(_no_store)])
def context_item(
    run_id: str,
    step: int,
    item_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    run = owned_run(db, run_id, owner_key=principal.owner_key, view_all=False)
    if run is None:
        raise HTTPException(404, "运行不存在")
    snapshot = next(
        (item for item in load_snapshots(db, run_id) if item.step_no == step), None
    )
    if snapshot is None:
        raise HTTPException(404, "上下文快照不存在")
    payload = load_context_payload(db, run, snapshot.payload_json, snapshot.step_no)
    item = _find_item(payload, item_id)
    if item is None:
        raise HTTPException(404, "上下文条目不存在")
    timing = tool_timing(db, run, item)
    if item.get("content") is not None:
        return {
            "item": item,
            "content": item["content"],
            "source_alive": True,
            "precision": item.get("precision") or "exact",
            **timing,
        }
    if item.get("type") in _SNAPSHOT_NOTES:
        return {
            "item": item,
            "content": item.get("preview") or "",
            "source_alive": True,
            "precision": item.get("precision") or "preview",
            **timing,
        }
    source = item.get("source") or {}
    if source.get("type") == "message" and source.get("message_id"):
        message = db.get(Message, source["message_id"])
        owner_run = db.get(Run, message.run_id) if message else None
        if message and owner_run and owner_run.conversation_id == run.conversation_id:
            return {
                "item": item,
                "content": message.content,
                "source_alive": True,
                "precision": "ref",
                **timing,
            }
    if source.get("type") == "chunk" and source.get("chunk_id"):
        chunk = db.get(Chunk, source["chunk_id"])
        document = db.get(Document, chunk.document_id) if chunk else None
        visible = document is not None and (
            document.owner_key == run.owner_key or document.kb_id == PUBLIC_KB_ID
        )
        if chunk and visible:
            return {
                "item": item,
                "content": chunk.text,
                "source_alive": True,
                "precision": "ref",
                **timing,
            }
    return {
        "item": item,
        "content": item.get("preview") or "",
        "source_alive": False,
        "precision": "preview",
        **timing,
    }
