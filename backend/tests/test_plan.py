"""PlanState：状态派生、非法计划不污染、取消收口。"""

from app.agent.core.plan import PlanState


def test_plan_derives_current_item_and_counts():
    plan = PlanState()
    ok, _, data = plan.update(
        {
            "goal": "研究 BGE-M3",
            "items": [
                {"id": "t1", "title": "确认范围", "status": "done"},
                {"id": "t2", "title": "检索资料", "status": "in_progress"},
                {"id": "t3", "title": "核对来源", "status": "pending"},
            ],
        }
    )
    assert ok is True
    assert data["status"] == "running"
    assert data["current_item_id"] == "t2"
    assert data["counts"] == {
        "total": 3,
        "done": 1,
        "in_progress": 1,
        "pending": 1,
        "failed": 0,
        "skipped": 0,
    }


def test_parallel_in_progress_is_allowed():
    plan = PlanState()
    ok, _, data = plan.update(
        {
            "items": [
                {"id": "t1", "title": "检索 A", "status": "in_progress"},
                {"id": "t2", "title": "检索 B", "status": "in_progress"},
                {"id": "t3", "title": "汇总", "status": "pending"},
            ]
        }
    )
    assert ok is True
    assert data["status"] == "running"
    assert data["current_item_id"] == "t1"
    assert data["counts"]["in_progress"] == 2
    assert data["version"] == 1


def test_invalid_plan_does_not_mutate_state():
    plan = PlanState()
    assert plan.update({"items": [{"title": "a", "status": "pending"}]})[0] is True
    before = plan.to_dict()
    ok, _, _ = plan.update(
        {
            "items": [
                {"id": "same", "title": "a", "status": "pending"},
                {"id": "same", "title": "b", "status": "pending"},
            ]
        }
    )
    assert ok is False
    assert plan.to_dict() == before


def test_finalize_marks_cancelled():
    plan = PlanState()
    plan.update({"items": [{"title": "a", "status": "in_progress"}]})
    plan.finalize("cancelled")
    assert plan.status == "cancelled"
    assert plan.current_item_id is None
