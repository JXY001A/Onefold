"""工具调用审计：往 tool_calls 表写一行。

与 messages 表分工：这里只存「可统计的摘要」（参数、耗时、成败、结果前 200 字），
网页正文只进 messages，避免同一份几 KB 的内容存两遍。
"""

import json
from uuid import uuid4

from ...db import SessionLocal
from ...models import ToolCall, now

SUMMARY_MAX = 200
# 结构化结果整体上限：几十条搜索结果也存得下，又能挡住异常的大对象
DATA_MAX = 200_000
_CLIP_STRING = 4000
_CLIP_ITEMS = 50
# 经过 Pydantic 严格校验、需要完整落库恢复的结构化工具结果（跳过列表裁剪）
_UNCLIPPED_KINDS = {"chart"}


def _clip_value(value):
    if isinstance(value, str):
        return value[:_CLIP_STRING] + "…" if len(value) > _CLIP_STRING else value
    if isinstance(value, list):
        return [_clip_value(entry) for entry in value[:_CLIP_ITEMS]]
    if isinstance(value, dict):
        return {str(key): _clip_value(entry) for key, entry in value.items()}
    return value


def serialize_tool_data(data: dict | None) -> str | None:
    """落库前递归裁剪大字段，保证 data_json 始终是合法 JSON。

    chart 的 spec 已由 Pydantic 限制大小/点数，列表不能被 50 项裁剪，否则刷新历史后图表会缺数据。
    """
    if not data:
        return None
    if str(data.get("kind") or "") in _UNCLIPPED_KINDS:
        raw = json.dumps(data, ensure_ascii=False, default=str)
    else:
        raw = json.dumps(_clip_value(data), ensure_ascii=False, default=str)
    if len(raw) <= DATA_MAX:
        return raw
    fallback = {
        "truncated": True,
        "display": data.get("display"),
        "keys": sorted(str(key) for key in data.keys())[:20],
    }
    return json.dumps(fallback, ensure_ascii=False, default=str)


def save_tool_call(
    run_id: str,
    tool_name: str,
    args: str,
    summary: str,
    status: str,
    elapsed_ms: int,
    llm_call_id: str | None = None,
    step: int = 0,
    error: str | None = None,
    data: dict | None = None,
) -> None:
    """写一条审计记录。失败也不该影响对话，所以吞掉异常由调用方记日志。"""
    db = SessionLocal()
    try:
        db.add(
            ToolCall(
                id=str(uuid4()),
                run_id=run_id,
                tool_name=tool_name[:64],
                args_json=args,
                result_summary=(summary or "")[:SUMMARY_MAX],
                data_json=serialize_tool_data(data),
                status=status,
                elapsed_ms=elapsed_ms,
                llm_call_id=llm_call_id,
                step=step,
                error=error,
                created_at=now(),
            )
        )
        db.commit()
    finally:
        db.close()
