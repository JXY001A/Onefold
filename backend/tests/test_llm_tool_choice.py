"""流式调用：有工具时固定发送 auto，保持各轮提示前缀稳定。"""

import pytest

from app.services import llm


class _Completions:
    def __init__(self):
        self.kwargs = None

    async def create(self, **kwargs):
        self.kwargs = kwargs

        async def empty():
            if False:
                yield None

        return empty()


class _Chat:
    def __init__(self):
        self.completions = _Completions()


class _Client:
    def __init__(self):
        self.chat = _Chat()


@pytest.mark.asyncio
async def test_stream_with_tools_sends_auto(monkeypatch):
    client = _Client()
    monkeypatch.setattr(llm, "get_client", lambda: client)
    tools = [{"type": "function", "function": {"name": "web_search", "parameters": {}}}]

    async for _ in llm.stream_with_tools(
        [{"role": "user", "content": "hi"}],
        tools=tools,
    ):
        pass

    assert client.chat.completions.kwargs["tools"] == tools
    assert client.chat.completions.kwargs["tool_choice"] == "auto"
