"""Agent 状态栏：代码派生字段，不包含外部正文。"""

from app.agent.context.status_bar import build_status_bar


def test_status_bar_contains_runtime_metrics_only():
    bar = build_status_bar(
        step=2,
        max_steps=6,
        tool_calls=3,
        last_tool={"name": "web_search", "ok": True},
        plan={
            "status": "running",
            "current_item_id": "t2",
            "counts": {"done": 1, "total": 3},
            "items": [{"id": "t2", "title": "检索资料", "status": "in_progress"}],
        },
    )
    assert bar["role"] == "user"
    assert bar["_note"] is True
    assert "当前步骤：2/6" in bar["content"]
    assert "已调用工具：3 次" in bar["content"]
    assert "当前任务：检索资料" in bar["content"]
    assert "web_search / ok" in bar["content"]
    assert "这是最后一步" not in bar["content"]


def test_status_bar_marks_final_step():
    bar = build_status_bar(step=3, max_steps=3, tool_calls=1, is_final=True)
    assert "这是最后一步" in bar["content"]


def test_status_bar_reminds_plan_update_before_final():
    plan = {
        "status": "running",
        "current_item_id": "t1",
        "counts": {"done": 0, "total": 2},
        "items": [{"id": "t1", "title": "检索资料", "status": "in_progress"}],
    }
    bar = build_status_bar(step=2, max_steps=3, tool_calls=1, plan=plan)
    assert "任务完成后先调用 todo_write" in bar["content"]
    assert "下一步是最后一步" in bar["content"]


def test_status_bar_skips_done_plan_hint():
    plan = {
        "status": "done",
        "current_item_id": None,
        "counts": {"done": 2, "total": 2},
        "items": [],
    }
    bar = build_status_bar(step=2, max_steps=3, tool_calls=1, plan=plan)
    assert "任务完成后先调用 todo_write" not in bar["content"]
