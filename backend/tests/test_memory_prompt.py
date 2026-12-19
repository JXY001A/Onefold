"""长期记忆说明：模型应知道后台自动提取，不能因没有写入工具而否认记忆能力。"""

from __future__ import annotations

from app.agent.context.context import SYSTEM_PROMPT
from app.agent.tools.memory_tool import MEMORY_SPEC


def test_system_prompt_explains_background_memory_extraction():
    # 明确告诉模型：记忆由后台自动提取，不能以“没有写入工具”为由拒绝记忆请求
    assert "自动提取" in SYSTEM_PROMPT
    assert "没有写入工具/无法写入长期记忆" in SYSTEM_PROMPT
    assert "memory_search（只读）" in SYSTEM_PROMPT
    # 用户明确要求记住时，不应擅自转成改 Skill 或知识页
    assert "编辑 SKILL.md/写入知识页" in SYSTEM_PROMPT
    # 记忆请求需要在本轮生效，而不是只口头答应
    assert "在本轮及后续按该偏好执行" in SYSTEM_PROMPT


def test_memory_tool_description_declares_read_only():
    description = MEMORY_SPEC["function"]["description"]
    assert "只读" in description
    assert "自动提取" in description
    assert "不能通过本工具写入" in description
