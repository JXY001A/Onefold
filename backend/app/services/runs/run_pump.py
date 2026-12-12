"""运行事件搬运：把 AgentRuntime 的事件流放进独立 Task，供 SSE 消费与外部取消。

取消接口需要按 run_id 拿到句柄才能停掉正在跑的 LLM 流，而 AgentRuntime.run
是 async generator，外部无法直接 cancel；这里用 Task + 队列包装：

- pump Task 消费 runtime.run，把事件放进队列；
- SSE 生成器只从队列取事件下发，不直接持有 runtime；
- 退出（正常 / 取消 / 异常）统一注销登记，并取消未完成的 Task。
"""

import asyncio
from contextlib import asynccontextmanager

from .run_registry import register_run, unregister_run


async def _pump(runtime, queue: asyncio.Queue, run_kwargs: dict) -> None:
    """消费 runtime.run 并把事件推进队列；任何结局都放结束哨兵。"""
    try:
        async for event in runtime.run(**run_kwargs):
            queue.put_nowait(event)
    finally:
        queue.put_nowait(None)


@asynccontextmanager
async def cancellable_events(runtime, **run_kwargs):
    """yield (queue, task)：事件从 queue 按序取出；task 可被取消接口叫停。

    run_id 从 run_kwargs 中取（runtime.run 的必填项），避免与位置参数重名。
    """
    run_id = run_kwargs["run_id"]
    # 队列用于在协程间传递事件
    queue: asyncio.Queue[dict | None] = asyncio.Queue()
    task = asyncio.create_task(_pump(runtime, queue, run_kwargs))
    register_run(run_id, task)
    try:
        yield queue, task
    finally:
        unregister_run(run_id)
        if not task.done():
            # 客户端断开时也要停 runtime，不能只靠消费侧不再取事件
            task.cancel()
