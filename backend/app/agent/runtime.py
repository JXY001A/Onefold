"""Agent Runtime：ReAct 循环（思考 → 调工具 → 再思考 → 作答）。

事件契约见 docs/architecture.md：token / tool_call / tool_result / done / error

设计要点：
    - runtime 不碰数据库：只维护 messages（发给 LLM 的完整上下文）与 transcript
      （要落库的 user/assistant/tool 三类消息），由 api 层统一写入。
    - 最后一步不再下发 tools，强制模型基于已有信息收尾，避免无限循环。
    - 工具失败也照常回填 tool 消息，让模型自己解释，而不是把异常抛给前端。
"""

from uuid import uuid4
import time

from ..services.infra.citations import extract_citations
from ..services.history import load_history
from ..services.llm import stream_with_tools
from ..services.memory import load_memory_context
from ..services.infra.pricing import cost_for
from ..services.infra.usage import estimate_tokens_for, merge_usage, read_usage
from . import tools as tool_registry
from .context import build_messages
from .rag_context import collect_rag_chunks
from .spec import RunSpec
from .tool_calls import brief, openai_call
from .trace import TraceCollector

class AgentRuntime:
    """一次对话的执行器。实例只服务一轮请求，用完即弃。"""

    def __init__(self) -> None:
        # 发给 LLM 的完整消息（含 system），本轮内逐步追加 assistant / tool
        self.messages: list[dict] = []
        # 要落库的消息（不含 system），失败或被取消时也能拿到已完成的部分
        self.transcript: list[dict] = []
        # 证据链产物：finalizer 在聊天结束后统一落库
        self.trace = TraceCollector(run_id="")
        self.citations: list[dict] = []
        self.usage = {
            "tokens_in": 0,
            "tokens_out": 0,
            "cost": None,
            "estimated": False,
            "pricing_version": "unconfigured",
        }

    async def run(
        self,
        query: str,
        *,
        spec: RunSpec,
        run_id: str = "",
        owner_key: str | None = None,
        user_id: str | None = None,
        conversation_id: str | None = None,
        memory_text: str | None = None,
    ):
        self.trace = TraceCollector(run_id=run_id)
        history = (
            load_history(owner_key or "", conversation_id)
            if spec.history_enabled
            else []
        )
        # retrieve 目前是空骨架，返回 []；编号与来源快照由 collect_rag_chunks 统一生成
        chunks = collect_rag_chunks(
            query,
            owner_key or "",
            conversation_id,
            spec.retrieval_top_k,
            spec.retrieval_enabled,
        )
        # 聊天层优先传会话快照；直接调用 Runtime 的旧路径才回退到实时读取
        if not spec.memory_enabled:
            memory_text = ""
        elif memory_text is None:
            try:
                memory_text = load_memory_context(owner_key or "", query)
            except Exception:
                memory_text = ""
        messages = build_messages(
            query,
            history,
            rag_chunks=chunks,
            memory_text=memory_text,
            max_turns=spec.history_turns,
        )
        # 可用工具由 Spec 过滤；最后一步不给工具，用来强制收尾
        tools = tool_registry.specs_for(spec.tools)
        self.messages = messages
        self.transcript = [{"role": "user", "content": query}]
        self.trace.add_context(messages, chunks, memory_text or "")
        self.trace.add_retrieval(chunks, spec.retrieval_top_k, spec.rerank)

        steps = spec.max_steps if tools else 1
        final_text = ""
        for step in range(1, steps + 1):
            use_tools = tools if (tools and step < steps) else None
            content = ""
            calls: list[dict] = []
            step_usage: dict = {}
            # 记录模型调用开始时间：单调时钟，这个时钟只增不减，永远向前，两次调用之差就是真实经过的时长。它的起点是任意的（通常是系统开机时长），所以：
            # 不能拿来算“现在几点”（不对应 Unix 时间戳）；
            # 但做减法 now - started 永远可靠。
            # 也就是说计算时间差是可靠的，不会因系统时间等相关因素变化而改变
            started = time.monotonic()

            async for ev in stream_with_tools(
                messages,
                use_tools,
                model=spec.model,
                temperature=spec.temperature,
            ):
                if ev["type"] == "delta":
                    content += ev["content"]
                    yield {"type": "token", "data": {"delta": ev["content"]}}
                elif ev["type"] == "tool_calls":
                    calls = ev["calls"]
                elif ev["type"] == "usage":
                    step_usage = ev["usage"]

            tokens_in, tokens_out = read_usage(step_usage)
            # 如果没有使用 LLM，则使用估算
            estimated = not bool(step_usage)
            if estimated:
                tokens_in, tokens_out = estimate_tokens_for(messages, content)
            cost, pricing_version = cost_for(tokens_in, tokens_out)
            merge_usage(
                self.usage,
                tokens_in=tokens_in,
                tokens_out=tokens_out,
                cost=cost,
                pricing_version=pricing_version,
                estimated=estimated,
            )
            self.trace.add_model(
                model=spec.model,
                elapsed_ms=int((time.monotonic() - started) * 1000),
                tokens_in=tokens_in,
                tokens_out=tokens_out,
                cost=cost,
                estimated=estimated,
            )
            final_text = content

            if not calls:
                final = {"role": "assistant", "content": content}
                messages.append(final)
                self.transcript.append(final)
                break

            assistant = {
                "role": "assistant",
                "content": content,
                "tool_calls": [openai_call(c, step, i) for i, c in enumerate(calls)],
            }
            messages.append(assistant)
            self.transcript.append(assistant)

            ctx = tool_registry.ToolContext(run_id=run_id, query=query, step=step)
            for call in assistant["tool_calls"]:
                fn = call["function"]
                yield {
                    "type": "tool_call",
                    "data": {"id": call["id"], "name": fn["name"], "arguments": brief(fn["arguments"])},
                }
                tool_started = time.monotonic()
                result = await tool_registry.execute(fn["name"], fn["arguments"], ctx, call["id"])
                self.trace.add_tool(
                    fn["name"],
                    fn["arguments"],
                    result.ok,
                    int((time.monotonic() - tool_started) * 1000),
                    result.error,
                )
                if not result.ok:
                    self.trace.add_fallback(fn["name"], result.error or "tool_failed")
                yield {
                    "type": "tool_result",
                    "data": {"id": call["id"], "name": fn["name"], "ok": result.ok,
                             "summary": result.summary, "ms": result.elapsed_ms,
                             "detail": result.data},
                }
                # 每个调用都必须回填一条 tool 消息，否则下一轮上游报「悬空 tool_calls」
                tool_msg = {"role": "tool", "tool_call_id": call["id"], "name": fn["name"], "content": result.text}
                messages.append(tool_msg)
                self.transcript.append(tool_msg)

        self.citations = extract_citations(final_text, chunks)
        self.trace.add_citation(self.citations)
        if self.citations:
            yield {"type": "citation", "data": {"items": self.citations}}
        yield {
            "type": "done",
            "data": {
                "run_id": run_id or str(uuid4()),
                "usage": dict(self.usage),
            },
        }
