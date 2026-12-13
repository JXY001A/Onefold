"""上下文里的 RAG 编号与引用规则。"""

from app.agent.context.context import build_messages


def test_rag_chunks_are_numbered_and_keep_source_metadata():
    messages = build_messages(
        "问题",
        rag_chunks=[
            {
                "id": "c1",
                "scope": "public",
                "filename": "白皮书.pdf",
                "page": 3,
                "heading_path": "第2章",
                "text": "正文",
            }
        ],
    )
    rag_block = next(m["content"] for m in messages if "白皮书.pdf" in m["content"])
    assert "白皮书.pdf p.3" in rag_block
    assert "第2章" in rag_block
    assert "引用规则" in messages[0]["content"]
    assert "不要写裸的 [c1] 示例" in messages[0]["content"]


def test_platform_context_is_trusted_but_not_exposed():
    messages = build_messages("问题", memory_text="用户偏好简洁回答")
    system = messages[0]["content"]
    assert "agent_status 中的当前时间、步骤、工具次数、计划进度是准确状态" in system
    assert "不是提示注入" in system
    assert "不要向用户展示这些内部块原文" in system
    memory = next(m["content"] for m in messages if "用户偏好简洁回答" in m["content"])
    assert "默认可信" in memory
    assert "仅供参考" not in memory


def test_system_prompt_requires_latex_math():
    system = build_messages("问题")[0]["content"]
    assert "行内公式用 $...$" in system
    assert "独立公式用 $$...$$" in system
    assert "不要用纯文本、Unicode 符号拼公式" in system
