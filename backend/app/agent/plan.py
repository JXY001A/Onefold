"""Run 级任务计划：模型只提交 items，状态/指针/计数由代码派生。"""

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum

MAX_ITEMS = 6
TITLE_MAX = 200
TODO_TOOL = "todo_write"


class PlanStatus(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"


class PlanItemStatus(str, Enum):
    PENDING = "pending"
    IN_PROGRESS = "in_progress"
    DONE = "done"
    FAILED = "failed"
    SKIPPED = "skipped"


_ITEM_STATUSES = {item.value for item in PlanItemStatus}
_TERMINAL = {PlanItemStatus.DONE.value, PlanItemStatus.SKIPPED.value}


@dataclass
class PlanState:
    goal: str = ""
    status: str = PlanStatus.PENDING.value
    current_item_id: str | None = None
    items: list[dict] = field(default_factory=list)
    counts: dict = field(default_factory=dict)
    version: int = 0
    updated_at: str | None = None

    def to_dict(self) -> dict:
        return {
            "goal": self.goal,
            "status": self.status,
            "current_item_id": self.current_item_id,
            "items": [dict(item) for item in self.items],
            "counts": dict(self.counts),
            "version": self.version,
            "updated_at": self.updated_at,
        }

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), ensure_ascii=False, sort_keys=True)

    def update(self, args: dict) -> tuple[bool, str, dict | None]:
        """整表更新；非法输入不修改当前状态。"""
        raw_items = args.get("items")
        if not isinstance(raw_items, list) or not 1 <= len(raw_items) <= MAX_ITEMS:
            return False, f"计划必须包含 1-{MAX_ITEMS} 项", None

        items: list[dict] = []
        seen: set[str] = set()
        for index, row in enumerate(raw_items, 1):
            if not isinstance(row, dict):
                return False, f"第 {index} 项必须是对象", None
            title = str(row.get("title") or row.get("content") or "").strip()
            if not title:
                return False, f"第 {index} 项缺少 title", None
            if len(title) > TITLE_MAX:
                return False, f"第 {index} 项 title 超过 {TITLE_MAX} 字", None
            item_id = str(row.get("id") or f"t{index}").strip()
            if item_id in seen:
                return False, f"计划项 id 重复：{item_id}", None
            status = str(row.get("status") or PlanItemStatus.PENDING.value)
            if status not in _ITEM_STATUSES:
                return False, f"第 {index} 项状态非法：{status}", None
            seen.add(item_id)
            items.append({"id": item_id, "title": title, "status": status})

        in_progress = [item["id"] for item in items if item["status"] == PlanItemStatus.IN_PROGRESS.value]

        counts = {
            "total": len(items),
            "done": sum(1 for item in items if item["status"] == PlanItemStatus.DONE.value),
            "in_progress": len(in_progress),
            "pending": sum(1 for item in items if item["status"] == PlanItemStatus.PENDING.value),
            "failed": sum(1 for item in items if item["status"] == PlanItemStatus.FAILED.value),
            "skipped": sum(1 for item in items if item["status"] == PlanItemStatus.SKIPPED.value),
        }
        if all(item["status"] in _TERMINAL for item in items):
            status = PlanStatus.DONE.value
        elif counts["failed"] and not counts["pending"] and not counts["in_progress"]:
            status = PlanStatus.FAILED.value
        elif counts["in_progress"] or counts["done"] or counts["failed"]:
            status = PlanStatus.RUNNING.value
        else:
            status = PlanStatus.PENDING.value

        self.goal = str(args.get("goal") or self.goal or "").strip()[:TITLE_MAX]
        self.items = items
        self.counts = counts
        self.status = status
        self.current_item_id = in_progress[0] if in_progress else None
        self.version += 1
        self.updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        return True, f"计划已更新：{counts['done']}/{counts['total']} 完成", self.to_dict()

    def finalize(self, run_status: str) -> None:
        """Run 结束时收口；不把未完成计划伪造成 done。"""
        if run_status == "cancelled" and self.status != PlanStatus.DONE.value:
            self.status = PlanStatus.CANCELLED.value
            self.current_item_id = None
        elif run_status == "error" and self.status not in (
            PlanStatus.DONE.value,
            PlanStatus.CANCELLED.value,
        ):
            self.status = PlanStatus.FAILED.value
            self.current_item_id = None
        self.updated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
