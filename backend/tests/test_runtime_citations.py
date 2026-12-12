"""Runtime 的引用与 usage 事件（不调用真实模型）。"""

import pytest

from app.agent.core import runtime as runtime_module
from app.agent.core.runtime import AgentRuntime
from app.agent.core.spec import resolve_run_spec
from app.rag.retrieve import RetrievedChunk


async def _fake_stream(*_args, **_kwargs):
    yield {"type": "delta", "content": "结论[c1]"}
    yield {"type": "usage", "usage": {"prompt_tokens": 12, "completion_tokens": 4}}


@pytest.mark.asyncio
async def test_runtime_emits_citation_and_usage(monkeypatch):
    chunk = {
        "id": "c1",
        "chunk_id": "chunk-1",
        "document_id": "doc-1",
        "filename": "白皮书.pdf",
        "page": 2,
        "heading_path": "第1章",
        "scope": "public",
        "text": "被引用的正文",
    }

    def fake_collect(*_args, **kwargs):
        registry = kwargs.get("registry")
        if registry is not None:
            registry.add(
                RetrievedChunk(
                    chunk_id="chunk-1",
                    document_id="doc-1",
                    text="被引用的正文",
                    filename="白皮书.pdf",
                    page=2,
                    heading_path="第1章",
                    scope="public",
                )
            )
        return [chunk]

    monkeypatch.setattr(runtime_module, "collect_rag_chunks", fake_collect)
    monkeypatch.setattr(runtime_module, "stream_with_tools", _fake_stream)

    spec = resolve_run_spec("member", preset="experiment")
    agent = AgentRuntime()
    events = [
        event
        async for event in agent.run(
            "问题",
            spec=spec,
            run_id="run-1",
            owner_key="user:u1",
        )
    ]

    citation = next(event for event in events if event["type"] == "citation")
    assert citation["data"]["items"][0]["id"] == "c1"
    assert citation["data"]["items"][0]["valid"] is True
    done = next(event for event in events if event["type"] == "done")
    assert done["data"]["usage"]["tokens_in"] == 12
    kinds = [step.kind for step in agent.trace.steps]
    assert "context" in kinds and "model" in kinds and "citation" in kinds
