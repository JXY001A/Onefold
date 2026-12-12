"""Agent 状态栏：每次模型调用前由代码生成，作为临时 user 备注注入。"""

from datetime import datetime, timezone

from .context_notes import NOTE_TITLE


def build_status_bar(
    *,
    step: int,
    max_steps: int,
    tool_calls: int,
    last_tool: dict | None = None,
    plan: dict | None = None,
    degraded: bool = False,
    is_final: bool = False,
) -> dict:
    """只放代码派生量；不写外部网页、用户记忆或工具正文。"""
    lines = [
        NOTE_TITLE,
        "<agent_status>",
        f"当前时间：{datetime.now(timezone.utc).isoformat(timespec='seconds')}",
        f"当前步骤：{step}/{max_steps}",
        f"已调用工具：{tool_calls} 次",
    ]
    if last_tool:
        lines.append(
            f"最近工具：{last_tool.get('name') or 'tool'} / "
            f"{'ok' if last_tool.get('ok') else 'error'}"
        )
    if plan:
        lines.append(
            f"计划进度：{plan.get('counts', {}).get('done', 0)}/"
            f"{plan.get('counts', {}).get('total', 0)}，"
            f"状态：{plan.get('status')}"
        )
        current = next(
            (item for item in plan.get("items", []) if item.get("id") == plan.get("current_item_id")),
            None,
        )
        if current:
            lines.append(f"当前任务：{current.get('title')}")
        if plan.get("status") in ("pending", "running") and not is_final:
            lines.append("任务完成后先调用 todo_write 更新状态，再开始下一项。")
            if step == max_steps - 1:
                lines.append("下一步是最后一步：请在本步结束前把已完成项标为 done。")
    lines.append(f"运行状态：{'degraded' if degraded else 'running'}")
    if is_final:
        lines.append("这是最后一步：请基于已有信息直接给出最终结果，不再调用工具。")
    lines.append("</agent_status>")
    return {"role": "user", "content": "\n".join(lines), "_note": True}
