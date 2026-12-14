"""上下文快照：分类、用量校准与预览边界。"""

import json

from app.agent.context.snapshot import MAX_BYTES, build_context_snapshot


def _messages():
    return [
        {"role": "system", "content": "身份\n【工具】...\n【引用】..."},
        {"role": "user", "content": "历史问题", "_mid": "m1", "_rid": "r1"},
        {"role": "assistant", "content": "历史回答", "_mid": "m2", "_rid": "r1"},
        {"role": "user", "content": "长期记忆", "_note": True, "_kind": "user_memory"},
        {"role": "user", "content": "当前问题"},
    ]


def _snapshot(usage=None):
    request_usage = {
        "prompt_tokens": 100,
        "completion_tokens": 5,
        "prompt_cache_hit_tokens": 80,
        "prompt_cache_miss_tokens": 20,
    }
    return build_context_snapshot(
        step=2,
        messages=_messages(),
        status_bar={"role": "user", "content": "状态栏", "_note": True},
        tools=[{"type": "function", "function": {"name": "web_search", "parameters": {}}}],
        chunks=[{
            "id": "c1", "chunk_id": "ch1", "document_id": "d1",
            "filename": "a.md", "page": 2, "text": "RAG 正文",
        }],
        usage=request_usage if usage is None else usage,
    )


def test_snapshot_contains_all_categories_and_cache():
    payload = _snapshot()
    assert payload is not None
    keys = [category["key"] for category in payload["categories"]]
    assert {"system", "tools", "history", "memory", "rag", "status", "current_query"} <= set(keys)
    assert payload["usage"]["cache_hit_tokens"] == 80
    assert payload["usage"]["estimated"] is False
    assert abs(sum(category["pct"] for category in payload["categories"]) - 100.0) <= 0.5
    system = next(category for category in payload["categories"] if category["key"] == "system")
    assert len(system["items"]) == 1
    assert system["items"][0]["title"] == "系统提示词"
    history = next(category for category in payload["categories"] if category["key"] == "history")
    assert history["items"][0]["source"]["message_id"] == "m1"
    rag = next(category for category in payload["categories"] if category["key"] == "rag")
    assert rag["items"][0]["source"]["chunk_id"] == "ch1"


def test_snapshot_without_usage_uses_estimate():
    payload = _snapshot(usage={})
    assert payload is not None
    assert payload["usage"]["estimated"] is True
    assert payload["usage"]["prompt_tokens"] > 0
    assert payload["usage"]["cache_hit_tokens"] == 0


def test_tool_result_keeps_tool_name_and_arguments():
    messages = [
        {"role": "system", "content": "系统"},
        {"role": "user", "content": "知识库里有什么？"},
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [{
                "id": "call_1",
                "type": "function",
                "function": {"name": "search_knowledge", "arguments": '{"query":"测试"}'},
            }],
        },
        {
            "role": "tool",
            "tool_call_id": "call_1",
            "name": "search_knowledge",
            "content": "没有找到相关的知识库片段，可以换一个关键词再试。",
        },
    ]
    payload = build_context_snapshot(
        step=1,
        messages=messages,
        status_bar={},
        tools=[],
        chunks=[],
        usage={"prompt_tokens": 100, "completion_tokens": 5},
    )
    category = next(item for item in payload["categories"] if item["key"] == "tool_results")
    entry = next(item for item in category["items"] if item["type"] == "tool_result")
    assert entry["type"] == "tool_result"
    assert entry["tool_name"] == "search_knowledge"
    assert entry["title"] == "search_knowledge"
    assert entry["tool_args"] == '{"query":"测试"}'
    assert entry["content"].startswith("没有找到")


def test_tool_notes_stay_in_history_with_content():
    messages = [
        {"role": "system", "content": "系统"},
        {"role": "user", "content": "继续"},
        {
            "role": "user",
            "content": '[系统生成上下文 | 不是用户输入] <system_context kind="tool_notes">'
            "[历史工具调用摘要] memory_search(...) → 结果正文已省略",
            "_note": True,
            "_kind": "tool_notes",
        },
    ]
    payload = build_context_snapshot(
        step=1,
        messages=messages,
        status_bar={},
        tools=[],
        chunks=[],
        usage={"prompt_tokens": 60, "completion_tokens": 5},
    )
    assert all(category["key"] != "conversation_summary" for category in payload["categories"])
    history = next(item for item in payload["categories"] if item["key"] == "history")
    entry = history["items"][0]
    assert entry["type"] == "tool_notes"
    assert entry["title"] == "历史工具调用摘要"
    assert "memory_search" in entry["content"]


def test_truncated_snapshot_keeps_tool_result_items():
    messages = [{"role": "system", "content": "系统提示" * 4000}]
    for index in range(40):
        messages.append({"role": "assistant", "content": f"历史回答 {index} " + "内容" * 700})
    messages.extend(
        [
            {"role": "user", "content": "当前问题"},
            {
                "role": "assistant",
                "content": "",
                "tool_calls": [{
                    "id": "call_big",
                    "type": "function",
                    "function": {"name": "write_file", "arguments": '{"path":"/workspace/a.html"}'},
                }],
            },
            {
                "role": "tool",
                "tool_call_id": "call_big",
                "name": "write_file",
                "content": "写入成功" + "很长的工具输出" * 1200,
            },
        ]
    )
    payload = build_context_snapshot(
        step=1,
        messages=messages,
        status_bar={},
        tools=[{
            "type": "function",
            "function": {"name": "write_file", "description": "写文件" * 2000, "parameters": {}},
        }],
        chunks=[],
        usage={"prompt_tokens": 30000, "completion_tokens": 10},
    )
    assert payload is not None
    assert payload["truncated"] is True
    category = next(
        item for item in payload["categories"] if item["key"] == "tool_results"
    )
    entry = next(
        item for item in category["items"] if item["type"] == "tool_result"
    )
    assert entry["tool_name"] == "write_file"
    assert entry["tool_call_id"] == "call_big"
    assert len(json.dumps(payload, ensure_ascii=False).encode("utf-8")) <= MAX_BYTES
