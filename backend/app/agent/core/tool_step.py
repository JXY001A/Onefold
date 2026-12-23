"""ReAct 单步里的工具调用执行：把事件、审计与回填收在一处。"""

import json
import time

from ...config import settings
from ..tools import registry as tool_registry
from .plan import TODO_TOOL
from .tool_calls import brief


def tool_message_content(text: str) -> str:
    """把工具结果写入模型历史时一次截断并固定，后续轮次不再重写该前缀。"""
    limit = max(0, int(settings.context_tool_result or 0))
    content = str(text or "")
    if limit <= 0 or len(content) <= limit:
        return content
    marker = f"\n…（工具结果已截断，原始 {len(content)} 字符）"
    if len(marker) >= limit:
        return content[:limit]
    return content[: limit - len(marker)] + marker


async def run_tool_calls(
    calls: list[dict],
    *,
    step: int,
    run_id: str,
    query: str,
    messages: list[dict],
    transcript: list[dict],
    trace,
    stats: dict,
    plan=None,
    scope=None,
    max_steps: int | None = None,
):
    """逐个执行工具，产出 SSE 事件并回填 tool 消息；保持调用成组。"""
    for call in calls:
        fn = call["function"]
        try:
            args = json.loads(fn.get("arguments") or "{}")
            if not isinstance(args, dict):
                args = {}
        except (TypeError, ValueError):
            args = {}
        descriptor = tool_registry.TOOL_BY_NAME.get(fn["name"])
        display = (
            descriptor.display(args, None)
            if descriptor is not None
            else {"label": fn["name"], "kind": "generic", "target": ""}
        )
        yield {
            "type": "activity",
            "data": {
                "state": "tool_running",
                "text": f"正在执行：{display.get('label') or fn['name']}",
                "step": step,
                "max_steps": max_steps,
                "tool": {"name": fn["name"], **display},
            },
        }
        yield {
            "type": "tool_call",
            "data": {"id": call["id"], "name": fn["name"], "arguments": brief(fn["arguments"])},
        }
        started = time.monotonic()
        ctx = tool_registry.ToolContext(
            run_id=run_id, query=query, step=step, plan=plan, scope=scope
        )
        result = await tool_registry.execute(fn["name"], fn["arguments"], ctx, call["id"])
        if fn["name"] != TODO_TOOL:
            stats["calls"] += 1
            stats["last"] = {"name": fn["name"], "ok": result.ok, "summary": result.summary}
        trace.add_tool(
            fn["name"],
            fn["arguments"],
            result.ok,
            int((time.monotonic() - started) * 1000),
            result.error,
        )
        if not result.ok:
            trace.add_fallback(fn["name"], result.error or "tool_failed")
        yield {
            "type": "tool_result",
            "data": {
                "id": call["id"],
                "name": fn["name"],
                "ok": result.ok,
                "summary": result.summary,
                "ms": result.elapsed_ms,
                "detail": result.data,
            },
        }
        tool_msg = {
            "role": "tool",
            "tool_call_id": call["id"],
            "name": fn["name"],
            "content": tool_message_content(result.text),
        }
        messages.append(tool_msg)
        transcript.append(tool_msg)
