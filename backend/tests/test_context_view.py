"""旧上下文快照读模型：system 合并、泛标题替换。"""

from app.services.runs.context_view import normalize_payload


def test_v1_system_merged_and_titles_use_message_preview():
    payload = {
        "version": 1,
        "categories": [
            {
                "key": "system",
                "label": "系统提示词",
                "tokens": 300,
                "pct": 30,
                "items": [
                    {"id": "system:0", "type": "system", "title": "系统提示词 · 1", "tokens": 100, "preview": "身份", "content": "身份", "precision": "exact", "source": {}},
                    {"id": "system:1", "type": "system", "title": "系统提示词 · 2", "tokens": 200, "preview": "规则", "content": "规则", "precision": "exact", "source": {}},
                ],
            },
            {
                "key": "current_query",
                "label": "当前问题",
                "tokens": 4,
                "pct": 1,
                "items": [{"id": "current_query:1", "type": "user", "title": "当前问题", "tokens": 4, "preview": "我选一", "precision": "exact", "source": {}}],
            },
            {
                "key": "history",
                "label": "历史消息",
                "tokens": 5,
                "pct": 1,
                "items": [{"id": "history:1", "type": "user", "title": "用户消息", "tokens": 5, "preview": "之前的提问", "precision": "ref", "source": {}}],
            },
        ],
    }
    out = normalize_payload(payload)
    system = next(category for category in out["categories"] if category["key"] == "system")
    assert len(system["items"]) == 1
    assert system["items"][0]["title"] == "系统提示词"
    assert system["items"][0]["tokens"] == 300
    assert "身份" in system["items"][0]["content"] and "规则" in system["items"][0]["content"]
    users = next(category for category in out["categories"] if category["key"] == "user_messages")
    assert [item["title"] for item in users["items"]] == ["我选一", "之前的提问"]


class _Message:
    role = "tool"
    tool_name = "search_knowledge"
    tool_calls_json = None


class _Db:
    def get(self, model, ident):
        return _Message() if ident == "m3" else None


def test_legacy_tool_result_title_restored_from_message():
    payload = {
        "categories": [{
            "key": "tool_results",
            "label": "工具结果",
            "tokens": 20,
            "pct": 20,
            "items": [{
                "id": "tool_results:3",
                "type": "tool",
                "title": "没有找到相关的知识库片段，可以换一个关键词再试。",
                "tokens": 20,
                "preview": "没有找到相关的知识库片段，可以换一个关键词再试。",
                "precision": "ref",
                "source": {"type": "message", "message_id": "m3"},
            }],
        }],
    }
    out = normalize_payload(payload, _Db())
    entry = out["categories"][0]["items"][0]
    assert entry["type"] == "tool_result"
    assert entry["tool_name"] == "search_knowledge"
    assert entry["title"] == "search_knowledge"


def test_notes_are_split_between_history_and_real_summary():
    payload = {
        "categories": [{
            "key": "history",
            "label": "历史消息",
            "tokens": 30,
            "pct": 30,
            "items": [
                {
                    "id": "history:2",
                    "type": "tool_notes",
                    "title": "历史工具调用摘要",
                    "tokens": 10,
                    "preview": "[历史工具调用摘要] memory_search(...)",
                    "precision": "preview",
                    "source": {},
                },
                {
                    "id": "history:3",
                    "type": "conversation_summary",
                    "title": "较早对话摘要",
                    "tokens": 20,
                    "preview": "[第 1-2 轮] 用户询问了偏好",
                    "precision": "preview",
                    "source": {},
                },
            ],
        }],
    }
    out = normalize_payload(payload)
    history = next(category for category in out["categories"] if category["key"] == "history")
    summary = next(
        category for category in out["categories"] if category["key"] == "conversation_summary"
    )
    assert [item["type"] for item in history["items"]] == ["tool_notes"]
    assert [item["type"] for item in summary["items"]] == ["conversation_summary"]
    assert history["items"][0]["title"] == "历史工具调用摘要"
