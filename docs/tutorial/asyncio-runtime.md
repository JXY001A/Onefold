# RunTime 协程控制 demo（自己手写版）

> 位置：接在 `asyncio-core.md` 的 Step 1–6 之后。  
> 目标：把 Queue、Task、async for、cancel、done、状态查询串成一个可复用的运行控制器。  
> 运行：保存为 `run_time_demo.py`，执行 `python3 run_time_demo.py`。

## 1. 这个 demo 在模拟什么

```text
start()
  └─ create_task(_run)          # 后台运行
        ├─ 产出 token 事件
        ├─ 正常结束 → done 事件
        └─ 被取消   → cancelled 事件

events()                        # 消费队列
cancel()                        # 外部叫停
status()                        # idle / running / done / cancelled
wait()                          # 等待底层 Task 收尾
```

它对应项目里的 `AgentRuntime + run_pump + run_registry`：Runtime 产事件，pump 搬进队列，外部按 run_id 取消。

## 2. 完整代码

```python
"""最小 RunTime 控制器：启动运行、消费事件、取消、查询状态。"""

import asyncio


class RunTimeController:
    """把一次运行包装成 Task + Queue，对外只暴露事件、取消和状态。"""

    def __init__(self, name: str, total: int = 5):
        self.name = name
        self.total = total
        self.queue: asyncio.Queue = asyncio.Queue()
        self.task: asyncio.Task | None = None

    async def _run(self):
        """模拟 AgentRuntime：持续产出 token，结束后放 done/结束哨兵。"""
        try:
            for index in range(self.total):
                await asyncio.sleep(0.1)
                self.queue.put_nowait({"type": "token", "data": f"t{index}"})
            self.queue.put_nowait({"type": "done", "data": None})
        except asyncio.CancelledError:
            # 取消也是一条事件，让消费侧知道是“被停”而不是正常完成
            self.queue.put_nowait({"type": "cancelled", "data": None})
            raise
        finally:
            self.queue.put_nowait(None)  # 结束哨兵，Queue 没有 EOF

    def start(self) -> "RunTimeController":
        self.task = asyncio.create_task(self._run())
        return self

    async def events(self):
        """消费事件；收到 None 就结束。"""
        while (event := await self.queue.get()) is not None:
            yield event

    def cancel(self) -> None:
        if self.task and not self.task.done():
            self.task.cancel()

    def status(self) -> str:
        if self.task is None:
            return "idle"
        if self.task.cancelled():
            return "cancelled"
        if self.task.done():
            return "done"
        return "running"

    async def wait(self) -> None:
        """等待底层 Task 收尾；取消是预期结局，不向调用方抛。"""
        if self.task is None:
            return
        try:
            await self.task
        except asyncio.CancelledError:
            pass


async def run_normal():
    print("\n[normal]")
    runtime = RunTimeController("normal", total=3).start()
    print("start status:", runtime.status())
    async for event in runtime.events():
        print("event:", event)
    await runtime.wait()
    print("end status:", runtime.status())


async def run_cancelled():
    print("\n[cancel]")
    runtime = RunTimeController("cancel", total=10).start()
    print("start status:", runtime.status())
    async for event in runtime.events():
        print("event:", event)
        if event["type"] == "token" and event["data"] == "t1":
            print(">>> 调用 cancel()")
            runtime.cancel()
    await runtime.wait()
    print("end status:", runtime.status())


async def main():
    await run_normal()
    await run_cancelled()


if __name__ == "__main__":
    asyncio.run(main())
```

## 3. 预期输出

```text
[normal]
start status: running
event: {'type': 'token', 'data': 't0'}
event: {'type': 'token', 'data': 't1'}
event: {'type': 'token', 'data': 't2'}
event: {'type': 'done', 'data': None}
end status: done

[cancel]
start status: running
event: {'type': 'token', 'data': 't0'}
event: {'type': 'token', 'data': 't1'}
>>> 调用 cancel()
event: {'type': 'cancelled', 'data': None}
end status: cancelled
```

## 4. 关键点

| 方法 | 作用 |
|---|---|
| `start()` | `create_task` 启动后台运行，返回控制器本身 |
| `events()` | `await queue.get()` 消费；`None` 结束 |
| `cancel()` | 只对未结束的 Task 调 `cancel()` |
| `status()` | `running` → `done` 或 `cancelled` |
| `wait()` | `await task`，把预期的 `CancelledError` 收掉 |

- 取消是**协作式**的：任务只在 `await` 点收到 `CancelledError`。
- `_run` 的 `finally` 一定放 `None`，保证消费者不会永久等队列。
- `async for` 消费队列时，取消事件和 `done` 事件互斥。
- 真实项目里 `status()` 还要查数据库；本 demo 只看 Task 状态。

## 5. 练习

1. 给 `status()` 增加 `error`：Task 以异常结束时返回 `error`。
2. 在 `run_cancelled` 里取消后故意不再 `await wait()`，观察 Task 的 warning。
3. 把 `total` 改成 1，验证“任务结束时取消”不会命中。
