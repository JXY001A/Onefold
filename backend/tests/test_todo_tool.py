"""todo_write 内部工具：合法计划返回 plan 数据，非法计划不修改状态。"""

import pytest

from app.agent.core.plan import PlanState
from app.agent.tools.registry import ToolContext, execute


@pytest.mark.asyncio
async def test_todo_write_returns_plan_data():
    plan = PlanState()
    result = await execute(
        "todo_write",
        '{"goal":"研究","items":[{"title":"检索","status":"in_progress"}]}',
        ToolContext(run_id="r1", query="q", step=1, plan=plan),
        "call-1",
    )
    assert result.ok is True
    assert result.data["kind"] == "plan"
    assert result.data["plan"]["current_item_id"] == "t1"


@pytest.mark.asyncio
async def test_todo_write_invalid_does_not_mutate():
    plan = PlanState()
    result = await execute(
        "todo_write",
        '{"items":[]}',
        ToolContext(run_id="r1", query="q", step=1, plan=plan),
        "call-2",
    )
    assert result.ok is False
    assert plan.items == []
