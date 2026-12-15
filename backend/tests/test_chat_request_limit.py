"""聊天输入长度限制：前后端保持一致，后端兜底校验。"""

import pytest
from pydantic import ValidationError

from app.api.chat.chat import MAX_MESSAGE_CHARS, ChatRequest


def test_chat_message_length_limit():
    assert MAX_MESSAGE_CHARS == 1000
    assert len(ChatRequest(message="字" * 1000).message) == 1000
    assert ChatRequest(message="", attachment_ids=["a1"]).message == ""
    with pytest.raises(ValidationError) as exc:
        ChatRequest(message="字" * 1001)
    assert "最多 1000 个字符" in str(exc.value)
