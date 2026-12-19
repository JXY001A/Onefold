"""Agent Runtime：ReAct 循环（思考 → 调工具 → 再思考 → 作答）。

事件契约见 docs/architecture.md：token / tool_call / tool_result / done / error

设计要点：
    - runtime 不碰数据库：只维护 messages（发给 LLM 的完整上下文）与 transcript
      （要落库的 user/assistant/tool 三类消息），由 api 层统一写入。
    - 最后一轮不改变 tools/tool_choice；只由 Agent 状态栏提示“直接出结果”。
    - 工具失败也照常回填 tool 消息，让模型自己解释，而不是把异常抛给前端。
"""

from uuid import uuid4
import time

from app.config import settings
from app.services.infra.citations import extract_citations
from app.services.history import load_history
from app.services.llm import stream_with_tools
from app.services.memory import load_memory_context
from app.services.infra.pricing import cost_for
from app.services.infra.usage import estimate_tokens_for, merge_usage, read_usage
from ..tools import registry as tool_registry
from ..context.context import build_messages
from ..context.context_notes import strip_internal
from .plan import PlanState
from ..context.rag_context import collect_rag_chunks
from ..policy import build_access_context
from .spec import RunSpec
from ..context.status_bar import build_status_bar
from .tool_calls import openai_call
from .tool_step import run_tool_calls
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
        self.tool_calls = 0
        self.last_tool: dict | None = None
        self.plan = PlanState()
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
        memory_delta_text: str | None = None,
        attachment_text: str | None = None,
        knowledge_text: str | None = None,
        model_context_text: str | None = None,
        skill_text: str | None = None,
        skill_delta_text: str | None = None,
        skill_ids: list[str] | None = None,
        role: str = "member",
    ):
        self.trace = TraceCollector(run_id=run_id)
        history = (
            load_history(owner_key or "", conversation_id)
            if spec.history_enabled
            else []
        )
        # 一次 Run 共用一套引用编号与访问上下文：自动检索与全部工具共用同一份权限
        access = build_access_context(
            owner_key or "",
            role,
            conversation_id=conversation_id,
            run_id=run_id,
        )
        scope = tool_registry.ToolScope(
            owner_key or "",
            conversation_id,
            skill_ids=frozenset(skill_ids or []),
            role=role,
            run_id=run_id,
            access=access,
        )
        chunks = collect_rag_chunks(
            query,
            owner_key or "",
            conversation_id,
            spec.retrieval_top_k,
            spec.retrieval_enabled,
            registry=scope.citations,
            allow_public=access.can_read_public,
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
            skill_text=skill_text,
            skill_delta_text=skill_delta_text,
            memory_text=memory_text,
            memory_delta_text=memory_delta_text,
            attachment_text=attachment_text,
            knowledge_text=knowledge_text,
            model_context_text=model_context_text,
            max_turns=spec.history_turns,
        )
        # 可用工具由 Spec 过滤；最后一轮也不改变 tools/tool_choice，只靠状态栏提示收尾
        tools = tool_registry.specs_for(
            spec.tools,
            *spec.tool_flags,
            guest=access.is_guest,
            access=access,
        )
        self.messages = messages
        self.transcript = [{"role": "user", "content": query}]
        self.trace.add_context(messages, chunks, memory_text or "", tools=tools)
        self.trace.add_retrieval(chunks, spec.retrieval_top_k, spec.rerank)
        steps = spec.max_steps if tools else 1
        final_text = ""
        for step in range(1, steps + 1):
            use_tools = tools if tools else None
            content = ""
            calls: list[dict] = []
            step_usage: dict = {}
            # 记录模型调用开始时间：单调时钟，这个时钟只增不减，永远向前，两次调用之差就是真实经过的时长。它的起点是任意的（通常是系统开机时长），所以：
            # 不能拿来算“现在几点”（不对应 Unix 时间戳）；
            # 但做减法 now - started 永远可靠。
            # 也就是说计算时间差是可靠的，不会因系统时间等相关因素变化而改变
            status_bar = build_status_bar(
                step=step,
                max_steps=steps,
                tool_calls=self.tool_calls,
                last_tool=self.last_tool,
                plan=self.plan.to_dict() if self.plan.items else None,
                is_final=(step == steps),
            )
            self.trace.add_status(step=step, text=status_bar["content"])
            yield {
                "type": "activity",
                "data": {
                    "state": "thinking",
                    "text": "模型思考中…",
                    "step": step,
                    "max_steps": steps,
                },
            }
            started = time.monotonic()
            generating = False
            async for ev in stream_with_tools(
                strip_internal(messages + [status_bar]),
                use_tools,
                model=spec.model,
                temperature=spec.temperature,
            ):
                if ev["type"] == "delta":
                    if not generating:
                        generating = True
                        yield {
                            "type": "activity",
                            "data": {
                                "state": "generating",
                                "text": "正在生成回答…",
                                "step": step,
                                "max_steps": steps,
                            },
                        }
                    content += ev["content"]
                    yield {"type": "token", "data": {"delta": ev["content"]}}
                elif ev["type"] == "tool_calls":
                    calls = ev["calls"]
                elif ev["type"] == "usage":
                    step_usage = ev["usage"]
                elif ev["type"] == "activity":
                    yield ev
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
            self.trace.add_context_snapshot(step, messages, status_bar, step_usage)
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

            stats = {"calls": self.tool_calls, "last": self.last_tool}
            try:
                async for event in run_tool_calls(
                    assistant["tool_calls"],
                    step=step,
                    run_id=run_id,
                    query=query,
                    messages=messages,
                    transcript=self.transcript,
                    trace=self.trace,
                    stats=stats,
                    plan=self.plan,
                    scope=scope,
                    max_steps=steps,
                ):
                    yield event
            finally:
                self.tool_calls = stats["calls"]
                self.last_tool = stats["last"]
                # 工具结果是下一步模型输入；取消/异常时也要刷新当前快照，
                # 避免洞察面板丢失已经执行的工具调用。
                self.trace.update_context_snapshot(step, messages, status_bar, step_usage)

        yield {
            "type": "activity",
            "data": {"state": "finalizing", "text": "正在整理结果…"},
        }
        self.citations = extract_citations(final_text, scope.citations.items())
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
