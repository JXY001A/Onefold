"""流式调用：有工具时固定发送 auto，保持各轮提示前缀稳定。"""

from types import SimpleNamespace

import pytest

from app.config import settings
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
    assert client.chat.completions.kwargs["reasoning_effort"] == settings.model_reasoning_effort


@pytest.mark.asyncio
async def test_stream_with_tools_emits_activity_for_reasoning(monkeypatch):
    class _ReasoningCompletions:
        async def create(self, **_kwargs):
            async def gen():
                yield SimpleNamespace(
                    choices=[SimpleNamespace(delta=SimpleNamespace(
                        content="", reasoning_content="先思考一下", tool_calls=None,
                    ))],
                    usage=None,
                )
                yield SimpleNamespace(
                    choices=[SimpleNamespace(delta=SimpleNamespace(
                        content="答案", reasoning_content=None, tool_calls=None,
                    ))],
                    usage=None,
                )

            return gen()

    client = SimpleNamespace(
        chat=SimpleNamespace(completions=_ReasoningCompletions())
    )
    monkeypatch.setattr(llm, "get_client", lambda: client)
    events = [
        event
        async for event in llm.stream_with_tools(
            [{"role": "user", "content": "hi"}], tools=[]
        )
    ]
    assert any(
        event["type"] == "activity" and event["data"]["state"] == "thinking"
        for event in events
    )
    assert any(event["type"] == "delta" and event["content"] == "答案" for event in events)
