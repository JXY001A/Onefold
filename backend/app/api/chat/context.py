"""会话面板上下文快照：轮次摘要、步骤明细与条目回源。"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Chunk, Document, Message, Run, ToolCall
from ...config import settings
from ...services.documents.knowledge_access import PUBLIC_KB_ID
from ...services.history import conversation_owned_by
from ...services.runs.context_store import load_snapshots, recent_runs
from ...services.runs.context_view import assistant_category, merge_category, normalize_payload, timing_of
from ...services.runs.lab_runs import owned_run, spec_of
from ..core.deps import Principal, current_principal

router = APIRouter()

# 这些条目由提示词动态生成，正文只存在于快照里，不存在可回源的消息/文档
_SNAPSHOT_NOTES = {"tool_notes", "trim_notice", "note", "conversation_summary"}

def _run_info(run: Run, model: str) -> dict:
    return {
        "id": run.id,
        "turn_no": run.turn_no,
        "model": model or spec_of(run).get("model") or "",
        "started_at": run.started_at.isoformat() if run.started_at else None,
    }


def _step_summary(snapshot, elapsed_ms: int = 0, db=None) -> dict:
    payload = normalize_payload(snapshot.payload_json, db)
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


def _tool_timing(db, run: Run, item: dict) -> dict:
    """工具结果条目对应审计行的耗时；旧快照用源消息或参数精确匹配回查。"""
    call_id = str(item.get("tool_call_id") or "")
    if not call_id:
        source = item.get("source") or {}
        if source.get("type") == "message" and source.get("message_id"):
            message = db.get(Message, source["message_id"])
            if message and message.role == "tool":
                call_id = str(message.tool_call_id or "")
    row = None
    if call_id:
        row = db.execute(
            select(ToolCall).where(
                ToolCall.run_id == run.id,
                ToolCall.llm_call_id == call_id,
            )
        ).scalars().first()
    if row is None:
        name = str(item.get("tool_name") or "")
        args = str(item.get("tool_args") or "")
        if name and args:
            row = db.execute(
                select(ToolCall).where(
                    ToolCall.run_id == run.id,
                    ToolCall.tool_name == name,
                    ToolCall.args_json == args,
                )
            ).scalars().first()
    if row is None or row.elapsed_ms is None:
        return {}
    return {"elapsed_ms": int(row.elapsed_ms)}


def _attach_tool_timing(payload: dict, db, run: Run) -> None:
    """把工具耗时挂到条目上，右侧列表可直接在标题后展示。"""
    for category in payload.get("categories") or []:
        for item in category.get("items") or []:
            if item.get("type") != "tool_result":
                continue
            timing = _tool_timing(db, run, item)
            if timing:
                item.update(timing)


@router.get("/conversations/{conversation_id}/context/latest")
def latest_context(
    conversation_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    if not conversation_owned_by(conversation_id, principal.owner_key):
        raise HTTPException(404, "会话不存在")
    runs = recent_runs(db, conversation_id)
    return {
        "conversation_id": conversation_id,
        "runs": runs,
        "latest_run_id": runs[0]["run_id"] if runs else None,
    }


@router.get("/runs/{run_id}/context")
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
        }
    selected = next(
        (item for item in snapshots if item.step_no == step), snapshots[-1]
    )
    payload = normalize_payload(selected.payload_json, db)
    assistant = assistant_category(db, run_id)
    if assistant:
        merge_category(payload, assistant)
    _attach_tool_timing(payload, db, run)
    model = snapshots[-1].model
    step_ms = timing["step_model_ms"]
    return {
        "run": _run_info(run, model),
        "steps": [
            _step_summary(item, step_ms[index] if index < len(step_ms) else 0, db)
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
    }


@router.get("/runs/{run_id}/context/steps/{step}/items/{item_id}")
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
    payload = normalize_payload(snapshot.payload_json, db)
    assistant = assistant_category(db, run_id)
    if assistant:
        merge_category(payload, assistant)
    item = _find_item(payload, item_id)
    if item is None:
        raise HTTPException(404, "上下文条目不存在")
    timing = _tool_timing(db, run, item)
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
