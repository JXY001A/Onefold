"""上下文角色布局：静态 system + 带标记的 user 备注。"""

from app.agent.context.context import build_messages
from app.agent.context.context_notes import strip_internal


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
