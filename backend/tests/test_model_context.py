"""通用界面上下文通道：参数校验、模型注入与上下文洞察可见性。"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.agent.context.context import build_messages
from app.agent.context.snapshot import build_context_snapshot
from app.api.chat.chat import ChatRequest
from app.services.model_context import (
    MODEL_CONTEXT_KIND_CHART_RETRY,
    ModelContextItem,
    render_model_context,
)


def _chart_retry_item() -> ModelContextItem:
    return ModelContextItem(
        kind=MODEL_CONTEXT_KIND_CHART_RETRY,
        title="黄金走势",
        payload={
            "chart_id": "c1234",
            "title": "黄金走势",
            "error": "combo.series.1.data.0: Input should be a valid number",
            "spec_excerpt": '{"type":"combo"}',
        },
    )


def test_model_context_validates_kind_error_and_size():
    item = _chart_retry_item()
    rendered = render_model_context([item])
    assert "黄金走势" in rendered and "combo.series.1.data.0" in rendered
    assert "重新调用 render_chart" in rendered

    with pytest.raises(ValidationError):
        ModelContextItem(kind="unknown_kind", payload={})
    with pytest.raises(ValidationError):
        ModelContextItem(kind=MODEL_CONTEXT_KIND_CHART_RETRY, payload={})
    with pytest.raises(ValidationError):
        ModelContextItem(
            kind=MODEL_CONTEXT_KIND_CHART_RETRY,
            payload={"error": "x", "spec_excerpt": "a" * (9 * 1024)},
        )

    # ChatRequest 接受该通用参数，且不会把它拼进用户消息正文
    request = ChatRequest(
        message="重试图表《黄金走势》",
        model_context=[_chart_retry_item().model_dump(mode="json")],
    )
    assert request.message == "重试图表《黄金走势》"
    assert request.model_context and request.model_context[0].kind == "chart_retry"


def test_model_context_injected_and_visible_in_context_snapshot():
    rendered = render_model_context([_chart_retry_item()])
    messages = build_messages(
        "重试图表《黄金走势》",
        model_context_text=rendered,
    )
    notes = [m for m in messages if m.get("_note") and m.get("_kind") == "model_context"]
    assert len(notes) == 1
    # 模型可见完整诊断；当前用户消息仍只是语义化的重试请求
    assert "combo.series.1.data.0" in notes[0]["content"]
    assert messages[-1] == {"role": "user", "content": "重试图表《黄金走势》"}

    # 上下文洞察必须展示注入内容而不是隐藏，便于定位问题
    snapshot = build_context_snapshot(
        step=1,
        messages=messages,
        status_bar={"role": "user", "content": "状态", "_note": True},
        tools=[],
        chunks=[],
        usage=None,
    )
    assert snapshot is not None
    history_category = next(c for c in snapshot["categories"] if c["key"] == "history")
    item = next(entry for entry in history_category["items"] if entry.get("type") == "model_context")
    assert item["title"] == "界面上下文"
    assert "combo.series.1.data.0" in item.get("content", "")
