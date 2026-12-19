"""聊天 SSE 接口：身份锁 → 配额头 → 全局信号量 → AgentRuntime → SSE。

配额在锁外给 HTTP 状态、锁内复查；并发与落库分别在 concurrency / run_finalizer。
"""

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from app.agent.core.runtime import AgentRuntime
from app.agent.core.spec import resolve_run_spec
from app.config import settings
from app.run_status import RunStatus
from app.services.attachments import AttachmentError, bind_attachments
from app.services.infra.chat_quota import chat_quota_denied
from app.services.knowledge.chat_refs import KnowledgeRefError, bind_knowledge_refs
from app.services.concurrency import GLOBAL_SEM, principal_lock
from app.services.history import (
    conversation_owned_by,
    create_run,
    get_or_create_conversation,
)
from app.services.memory import get_chat_memory_snapshot, pending_memory_updates
from app.services.model_context import (
    MODEL_CONTEXT_MAX_ITEMS,
    MODEL_CONTEXT_MAX_TOTAL_BYTES,
    ModelContextItem,
    model_context_total_bytes,
    render_model_context,
)
from app.services.skills import (
    SkillStoreError,
    initialize,
    pending as pending_skill_changes,
    reconcile,
    snapshot as skill_snapshot,
)
from app.services.runs.run_finalizer import finalize_run
from app.services.runs.run_pump import cancellable_events
from app.services.runs.task_hash import task_hash
from ..core.deps import Principal, current_principal
from ..core.sse import event_stream, sse_event

router = APIRouter()
logger = logging.getLogger("onefold.chat")
MAX_MESSAGE_CHARS = 1000


class ChatRequest(BaseModel):
    # 本次用户输入的消息内容（必填，最多 1000 字符）
    message: str
    # 会话 ID：多轮对话时沿用同一 ID 以关联上下文，单轮对话可省略
    conversation_id: str | None = None
    # 仅新会话使用：首轮 Skill 选择；已有会话以 PUT /conversations/{id}/skills 为准
    skill_ids: list[str] | None = None
    # 本轮上传的用户附件 ID（先经 /api/attachments 上传并暂存）
    attachment_ids: list[str] | None = None
    # 本轮 @ 引用的个人知识页：[{page_id, version_id?, mode?}] 或 [page_id]
    knowledge_refs: list[dict | str] | None = None
    # 界面回传给模型的隐藏上下文：不进入用户可见消息正文，但会出现在上下文洞察快照中
    model_context: list[ModelContextItem] | None = Field(
        default=None, max_length=MODEL_CONTEXT_MAX_ITEMS
    )

    @field_validator("model_context")
    @classmethod
    def validate_model_context_size(
        cls, value: list[ModelContextItem] | None
    ) -> list[ModelContextItem] | None:
        if model_context_total_bytes(value) > MODEL_CONTEXT_MAX_TOTAL_BYTES:
            raise ValueError(f"界面上下文总计不能超过 {MODEL_CONTEXT_MAX_TOTAL_BYTES} 字节")
        return value

    @field_validator("message")
    @classmethod
    def validate_message_length(cls, value: str) -> str:
        if len(value) > MAX_MESSAGE_CHARS:
            raise ValueError(f"单条消息最多 {MAX_MESSAGE_CHARS} 个字符")
        return value


@router.post("/chat")
async def chat(
    body: ChatRequest,
    # FastAPI 看到 Depends(current_principal) 会先执行它，把身份对象注入 principal，
    # 函数体里不需要写任何鉴权代码就能拿到「当前请求是谁」。
    principal: Principal = Depends(current_principal),
):
    """聊天入口：返回 StreamingResponse，真正的排队与执行在 gen() 内。"""

    # 归属校验：回传 conversation_id 时必须属于当前身份；越权只看归属，不看身份类型。
    if body.conversation_id and not conversation_owned_by(
        body.conversation_id, principal.owner_key
    ):
        raise HTTPException(403, "无权访问该会话")

    # 先用普通 HTTP 错误给前端明确状态；并发窗口内还会在锁内复查一次。
    # 游客以及注册用户不同回话轮数策略额度卡点，超出则拒绝
    denied = chat_quota_denied(
        role=principal.role, owner_key=principal.owner_key, created_at=principal.created_at
    )
    if denied:
        status, code, message = denied
        raise HTTPException(status, message, headers={"X-Onefold-Code": code})

    async def gen():
        # 会话 ID 在拿到许可后才确定：不传则新建（标题取首条消息），传入则刷新活跃时间。
        # 放在排队之后，避免排队超时的请求在白建一条会话记录。
        try:
            async with principal_lock(principal.lock_key):
                # 锁内复查：防止同一身份的并发请求都通过锁外预检
                denied = chat_quota_denied(
                    role=principal.role,
                    owner_key=principal.owner_key,
                    created_at=principal.created_at,
                )
                if denied:
                    _, code, message = denied
                    yield sse_event("error", {"code": code, "message": message})
                    return
                # 第一道闸：身份锁；锁内复查配额，再拿全局信号量（超时即 error 事件）。
                try:
                    await asyncio.wait_for(
                        GLOBAL_SEM.acquire(), timeout=settings.queue_timeout_s
                    )
                except asyncio.TimeoutError:
                    yield sse_event(
                        "error",
                        {"code": "queue_timeout", "message": "排队超时，请稍后再试"},
                    )
                    return

                # —— 两道闸均已通过：获得执行资格，进入真正的执行阶段 ——
                # 本轮运行状态：默认 error；正常走完改 done；客户端断开改 cancelled（取值见 RunStatus）。
                status = RunStatus.ERROR

                # 会话/运行 ID 在数据库写入成功后才确定；提前声明便于 finally 使用
                conversation_id: str | None = None
                run_id: str | None = None

                # 本轮运行器：落库时读它的 transcript（含 user / assistant / tool 三步）
                runtime: AgentRuntime | None = None
                run_error: str | None = None
                skill_text, skill_delta, skill_delta_seq = "", "", 0
                selected_skill_ids: list[str] = []
                attachment_text = ""
                knowledge_refs: list[dict] = []
                knowledge_text = ""
                try:
                    # 本轮生效配置与任务指纹必须在建 run 前确定，随 run 一起冻结
                    spec = resolve_run_spec(principal.role)
                    # body.message 会得到相同的 run_task_hash，会清楚掉空格之类的字符
                    run_task_hash = task_hash(body.message)

                    # 获取或创建会话：会话 ID 通过 meta 事件下发，前端后续轮次回传复用。
                    # 传入 conversation_id 校验校验通过直接返回反之抛出异常，如果不存在则创建新会话，返回 conversation_id
                    new_conversation = body.conversation_id is None
                    conversation_id = get_or_create_conversation(
                        owner_key=principal.owner_key,
                        conversation_id=body.conversation_id,
                        title_seed=body.message,
                    )
                    try:
                        if new_conversation:
                            initialize(conversation_id, principal.owner_key, body.skill_ids)
                        else:
                            reconcile(conversation_id, principal.owner_key)
                        skill_text, selected_skill_ids = skill_snapshot(
                            conversation_id, principal.owner_key
                        )
                        skill_delta, skill_delta_seq = pending_skill_changes(
                            conversation_id, principal.owner_key
                        )
                    except SkillStoreError as exc:
                        yield sse_event(
                            "error", {"code": "skill_invalid", "message": str(exc)}
                        )
                        return
                    except Exception:
                        skill_text, skill_delta, skill_delta_seq = "", "", 0
                        selected_skill_ids = []
                    # 创建新的轮次
                    run_id, turn_no = create_run(
                        principal.user_id,
                        conversation_id,
                        owner_key=principal.owner_key,
                        task_hash=run_task_hash,
                        spec_preset=spec.preset,
                        spec_json=spec.to_json(),
                    )
                    try:
                        _attachment_refs, attachment_text = bind_attachments(
                            principal.owner_key,
                            conversation_id,
                            run_id,
                            list(body.attachment_ids or []),
                        )
                    except AttachmentError as exc:
                        yield sse_event(
                            "error", {"code": "attachment_invalid", "message": str(exc)}
                        )
                        return
                    try:
                        knowledge_refs, knowledge_text = bind_knowledge_refs(
                            principal.owner_key,
                            conversation_id,
                            run_id,
                            body.knowledge_refs,
                        )
                    except KnowledgeRefError as exc:
                        yield sse_event(
                            "error", {"code": "knowledge_invalid", "message": str(exc)}
                        )
                        return

                    # 会话级记忆快照：整个会话复用，worker 更新记忆不影响进行中的对话
                    memory_snapshot = get_chat_memory_snapshot(
                        conversation_id=conversation_id,
                        owner_key=principal.owner_key,
                        query=body.message,
                        memory_enabled=spec.memory_enabled,
                    )
                    memory_delta, memory_delta_seq = "", 0
                    if spec.memory_enabled:
                        try:
                            memory_delta, memory_delta_seq = pending_memory_updates(
                                conversation_id, principal.owner_key
                            )
                        except Exception:
                            memory_delta, memory_delta_seq = "", 0

                    # 通知前端开始执行；position 0 表示已拿到许可。
                    yield sse_event("queue", {"position": 0})
                    model_context_text = render_model_context(body.model_context)

                    # run_id 供关联/取消，turn_no 供轮次锚点定位，conversation_id 供后续轮次复用。
                    yield sse_event(
                        "meta",
                        {
                            "run_id": run_id,
                            "turn_no": turn_no,
                            "model": spec.model,
                            "conversation_id": conversation_id,
                        },
                    )
                    # 驱动 AgentRuntime 执行：事件经独立 Task 搬运，取消接口按 run_id 叫停；执行时长不受 wait_for 限制。
                    runtime = AgentRuntime()
                    async with cancellable_events(
                        runtime,
                        query=body.message,
                        spec=spec,
                        run_id=run_id,
                        owner_key=principal.owner_key,
                        user_id=principal.user_id,
                        conversation_id=conversation_id,
                        memory_text=memory_snapshot,
                        memory_delta_text=memory_delta,
                        attachment_text=attachment_text,
                        knowledge_text=knowledge_text,
                        model_context_text=model_context_text,
                        skill_text=skill_text,
                        skill_delta_text=skill_delta,
                        skill_ids=selected_skill_ids,
                        role=principal.role,
                    ) as (queue, pump_task):
                        # 海象运算符取值即判空：await 在队空时挂起等 pump 推事件，不阻塞事件循环；
                        # None 是 pump 收尾时塞的哨兵（asyncio.Queue 没有 EOF），收到即退出。
                        # 括号必须加："is not" 优先级高于 ":="，否则赋成的是布尔值而非事件。
                        while (event := await queue.get()) is not None:
                            yield sse_event(event["type"], event["data"])
                        # 收尾区分三种结局：被取消 / runtime 异常 / 正常完成
                        if pump_task.cancelled():
                            yield sse_event("cancelled", {"run_id": run_id})
                            status = RunStatus.CANCELLED
                        else:
                            exc = pump_task.exception()
                            if exc is not None:
                                run_error = f"{type(exc).__name__}: {exc}"
                                logger.error("chat runtime failed: %s", run_error, exc_info=exc)
                                yield sse_event(
                                    "error",
                                    {"code": "run_error", "message": f"执行失败：{exc}"},
                                )
                                status = RunStatus.ERROR
                            else:
                                status = RunStatus.DONE
                except asyncio.CancelledError:
                    # 客户端中途断开：已生成的部分回答照样保留，run 标记为 cancelled
                    status = RunStatus.CANCELLED
                    raise
                except Exception as exc:  # noqa: BLE001
                    status = RunStatus.ERROR
                    run_error = f"{type(exc).__name__}: {exc}"
                    logger.exception("chat request failed")
                    yield sse_event(
                        "error",
                        {"code": "run_error", "message": f"执行失败：{exc}"},
                    )
                finally:
                    # 必须归还许可，否则信号量会被耗尽；落库交给 finalizer，失败也不影响已返回内容。
                    GLOBAL_SEM.release()

                    finalize_run(
                        run_id=run_id,
                        status=status,
                        owner_key=principal.owner_key,
                        user_id=principal.user_id,
                        role=principal.role,
                        conversation_id=conversation_id,
                        message=body.message,
                        transcript=list(runtime.transcript) if runtime else [],
                        citations=runtime.citations if runtime else None,
                        trace_steps=runtime.trace.steps if runtime else None,
                        context_steps=runtime.trace.context_snapshots if runtime else None,
                        usage=runtime.usage if runtime else None,
                        plan=runtime.plan if runtime else None,
                        error=run_error,
                        memory_delta_seq=memory_delta_seq,
                        skill_changes_seq=skill_delta_seq,
                    )

                # 走到这里说明本轮已收尾（正常完成 / 服务端取消 / runtime 异常都已处理）。
                # async with 退出时自动释放身份锁，同一身份的下一个请求得以继续。
        except asyncio.CancelledError:
            # 客户端断开：信号量已在 finally 归还；这里必须原样 re-raise，
            # 否则 Starlette 会看到生成器未真正结束。
            raise

    # 以流式响应的方式返回生成器。
    return event_stream(gen())