"""上下文角色布局：静态 system + 带标记的 user 备注。"""

from app.agent.context.context import build_messages
from app.agent.context.context_notes import strip_internal
from app.agent.core.tool_step import tool_message_content
from app.config import settings


def test_only_static_system_and_dynamic_notes():
    messages = build_messages(
        "真实问题",
        history=[{"role": "user", "content": "历史问题"}],
        rag_chunks=[{"id": "c1", "scope": "public", "filename": "doc.md", "page": 1, "text": "RAG_UNIQUE_TEXT"}],
        skill_text="技能文本",
        memory_text="记忆文本",
    )
    systems = [m for m in messages if m["role"] == "system"]
    assert len(systems) == 1
    assert "RAG_UNIQUE_TEXT" not in systems[0]["content"]
    assert "技能文本" not in systems[0]["content"]
    assert "记忆文本" not in systems[0]["content"]

    notes = [m for m in messages if m.get("_note")]
    assert notes
    assert all(m["role"] == "user" for m in notes)
    assert any('kind="document_refs"' in m["content"] for m in notes)
    assert any('kind="skill"' in m["content"] for m in notes)
    assert any('kind="user_memory"' in m["content"] for m in notes)


def test_internal_note_field_is_not_sent_to_model():
    messages = build_messages("问题", memory_text="记忆")
    cleaned = strip_internal(messages)
    assert all("_note" not in m for m in cleaned)


def test_notes_do_not_count_as_history_turns():
    history = [
        {"role": "user", "content": "笔记", "_note": True},
        {"role": "user", "content": "问题 1"},
        {"role": "assistant", "content": "答 1"},
        {"role": "user", "content": "问题 2"},
    ]
    messages = build_messages("当前问题", history=history, max_turns=1)
    assert "问题 1" not in "\n".join(m["content"] for m in messages)
    assert "问题 2" in "\n".join(m["content"] for m in messages)


def test_default_history_keeps_all_turns():
    history = []
    for turn in range(1, 51):
        history.append({"role": "user", "content": f"问题{turn}"})
        history.append({"role": "assistant", "content": f"回答{turn}"})

    messages = build_messages("当前问题", history=history)
    joined = "\n".join(m["content"] for m in messages)
    assert "问题1" in joined
    assert "问题50" in joined


def test_tool_message_content_caps_at_write_time(monkeypatch):
    monkeypatch.setattr(settings, "context_tool_result", 100)
    text = "y" * 500

    capped = tool_message_content(text)
    assert len(capped) <= 100
    assert capped.startswith("y" * 50)
    assert "已截断" in capped
    # 同一条工具结果每次生成完全一致，保证历史前缀稳定
    assert tool_message_content(text) == capped
    assert tool_message_content("短结果") == "短结果"

    monkeypatch.setattr(settings, "context_tool_result", 0)
    assert tool_message_content(text) == text
