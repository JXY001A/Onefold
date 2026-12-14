"""todo_write 的工具声明；执行仍由 PlanState 负责。"""

TODO_SPEC = {
    "type": "function",
    "function": {
        "name": "todo_write",
        "description": "创建或更新当前 Run 的任务计划。提交完整 items；status 由代码派生。"
        "复杂任务先建计划，开始一步标 in_progress，工具结果后标 done/failed/skipped。"
        "并行执行时可以同时标记多个 in_progress。",
        "parameters": {
            "type": "object",
            "properties": {
                "goal": {"type": "string", "description": "任务目标，≤200 字"},
                "items": {
                    "type": "array",
                    "maxItems": 6,
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": {"type": "string", "description": "稳定 id；缺省自动补 t1.."},
                            "title": {"type": "string", "description": "任务标题，≤200 字"},
                            "status": {
                                "type": "string",
                                "enum": ["pending", "in_progress", "done", "failed", "skipped"],
                            },
                        },
                        "required": ["title", "status"],
                    },
                },
            },
            "required": ["items"],
        },
    },
}
