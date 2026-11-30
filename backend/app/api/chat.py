"""聊天 SSE 接口：身份锁 → 配额头 → 全局信号量 → AgentRuntime → SSE。

配额在锁外给 HTTP 状态、锁内复查；并发与落库分别在 concurrency / run_finalizer。
"""

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..agent.runtime import AgentRuntime
from ..agent.spec import resolve_run_spec
from ..config import settings
from ..services.chat_quota import chat_quota_denied
from ..services.concurrency import GLOBAL_SEM, principal_lock
from ..services.history import (
    conversation_owned_by,
    create_run,
    get_or_create_conversation,
)
from ..services.memory import get_memory_snapshot
from ..services.run_finalizer import finalize_run
from ..services.task_hash import task_hash
from .deps import Principal, current_principal
from .sse import event_stream, sse_event

logger = logging.getLogger(__name__)

router = APIRouter()


class ChatRequest(BaseModel):
    # 本次用户输入的消息内容（必填）
    message: str
    # 会话 ID：多轮对话时沿用同一 ID 以关联上下文，单轮对话可省略
    conversation_id: str | None = None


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
                # 本轮运行状态：默认 error；正常走完改 done；客户端断开改 cancelled。
                status = "error"

                # 会话/运行 ID 在数据库写入成功后才确定；提前声明便于 finally 使用
                conversation_id: str | None = None
                run_id: str | None = None

                # 本轮运行器：落库时读它的 transcript（含 user / assistant / tool 三步）
                runtime: AgentRuntime | None = None
                try:
                    # 本轮生效配置与任务指纹必须在建 run 前确定，随 run 一起冻结
                    spec = resolve_run_spec(principal.role)
                    run_task_hash = task_hash(body.message)

                    # 定位/新建会话（后端生成 ID，并通过 meta 事件下发，前端后续轮次回传复用），
                    # 再建本轮 run：消息通过 run_id 归属到会话。
                    conversation_id = get_or_create_conversation(
                        owner_key=principal.owner_key,
                        conversation_id=body.conversation_id,
                        title_seed=body.message,
                    )

                    run_id = create_run(
                        principal.user_id,
                        conversation_id,
                        owner_key=principal.owner_key,
                        task_hash=run_task_hash,
                        spec_preset=spec.preset,
                        spec_json=spec.to_json(),
                    )

                    # 会话级记忆快照：整个会话复用，worker 更新记忆不影响进行中的对话
                    if not spec.memory_enabled:
                        memory_snapshot = ""
                    else:
                        try:
                            memory_snapshot = get_memory_snapshot(
                                conversation_id, principal.owner_key, body.message
                            )
                        except Exception:
                            logger.exception("load memory snapshot failed: %s", conversation_id)
                            memory_snapshot = ""

                    # 通知前端开始执行；position 0 表示已拿到许可。
                    yield sse_event("queue", {"position": 0})

                    # run_id 供关联/取消，conversation_id 供后续轮次复用。
                    yield sse_event(
                        "meta",
                        {
                            "run_id": run_id,
                            "model": spec.model,
                            "conversation_id": conversation_id,
                        },
                    )
                    # 驱动 AgentRuntime 执行：它自己按需加载历史（含工具步骤），
                    # 并把每个内部事件原样转成 SSE 下发。执行时长不受 wait_for 限制。
                    runtime = AgentRuntime()
                    async for event in runtime.run(
                        query=body.message,
                        spec=spec,
                        run_id=run_id,
                        owner_key=principal.owner_key,
                        user_id=principal.user_id,
                        conversation_id=conversation_id,
                        memory_text=memory_snapshot,
                    ):
                        yield sse_event(event["type"], event["data"])
                    status = "done"
                except asyncio.CancelledError:
                    # 客户端中途断开：已生成的部分回答照样保留，run 标记为 cancelled
                    status = "cancelled"
                    raise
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
                        usage=runtime.usage if runtime else None,
                    )

                # 走到这里说明执行正常结束（未超时、未取消）。
                # async with 退出时自动释放身份锁，同一身份的下一个请求得以继续。
        except asyncio.CancelledError:
            # 客户端断开：信号量已在 finally 归还；这里必须原样 re-raise，
            # 否则 Starlette 会看到生成器未真正结束。
            raise

    # 以流式响应的方式返回生成器。
    return event_stream(gen())


@router.post("/runs/{run_id}/cancel")
async def cancel_run(run_id: str):
    """按 run_id 取消正在执行的运行（骨架占位）。

    目前未实现：要真正生效，需要在 chat 的 gen() 中把 AgentRuntime 的执行
    封装成 asyncio.Task，并按 run_id 登记到任务表，此接口再从中查找并 cancel。
    """
    # TODO: 按 run_id 找到 asyncio.Task 并 cancel
    return {"ok": True, "run_id": run_id, "note": "TODO"}