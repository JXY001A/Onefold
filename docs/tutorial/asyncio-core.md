# asyncio 实战教程（自己实现）

> 用法：每一步先自己写，跑出预期输出后再进入下一步。  
> 提示只给方向，不给完整答案；卡住时把你的代码贴给我，我按你的写法纠正。  
> 环境：Python 3.11+。

## 准备

新建 `asyncio_demo.py`，先只写：

```python
import asyncio

async def main():
    print("start")

asyncio.run(main())
```

验收：终端输出 `start`。

## Step 1：async def + await

目标：理解协程函数不会自己执行，必须被 `asyncio.run` 或任务驱动。

要求：

- 写 `async def hello()`。
- 打印 `开始`。
- `await asyncio.sleep(0.1)`。
- 打印 `结束`。
- 用 `asyncio.run(hello())` 运行。

预期输出：

```text
开始
结束
```

自检：如果没有 `asyncio.run`，直接调用 `hello()` 会得到什么？写一行注释记录答案。

## Step 2：async generator + async for

目标：让函数一次产出一个值，而不是一次 return。

要求：

- 写 `async def producer()`。
- 循环 3 次。
- 每次 `await asyncio.sleep(0.05)`，然后 `yield f"token-{i}"`。
- 在 `main` 里用 `async for event in producer():` 打印每个事件。

预期输出：

```text
token-0
token-1
token-2
```

提示：`yield` 的函数是异步生成器；它只能被 `async for` 或 `anext()` 消费。

## Step 3：Queue + Task + 结束哨兵

目标：把生产者放进后台任务，消费者从队列取事件。

要求：

- 创建 `queue = asyncio.Queue()`。
- 写 `async def pump(queue)`：
  - `async for event in producer():`
  - 用 `queue.put_nowait(event)` 放进队列。
  - 循环结束后 `queue.put_nowait(None)`，`None` 是结束哨兵。
- 在 `main` 里：
  - `task = asyncio.create_task(pump(queue))`
  - 打印 `task.done()`。
  - 写 `while (event := await queue.get()) is not None:` 打印事件。
  - 循环结束后 `await task`，再打印 `task.done()`。

预期输出：

```text
任务刚创建：done = False
消费者收到： token-0
消费者收到： token-1
消费者收到： token-2
生产者结束：done = True
```

自检：

1. 为什么需要 `None`？如果删除会怎样？
2. `put_nowait` 和生产者的 `await sleep` 谁在等待？
3. 如果消费者很慢，无界队列会发生什么？

## Step 4：create_task + cancel + done

目标：学会从外部取消一个正在等待的任务。

要求：

- 写 `async def slow_worker()`：
  - 打印 `worker 开始`。
  - `await asyncio.sleep(10)`。
  - 用 `try/except asyncio.CancelledError` 捕获取消，打印 `worker 内部收到取消` 后 **重新抛出**。
  - 加 `finally` 打印 `worker finally 清理`。
- 在 `main` 里：
  - `task = asyncio.create_task(slow_worker())`
  - `await asyncio.sleep(0.1)`，打印取消前的 `task.done()`。
  - `task.cancel()`。
  - `try: await task except asyncio.CancelledError:` 打印 `外部收到 CancelledError`。
  - 打印 `task.done()` 和 `task.cancelled()`。
  - 再调用一次 `task.exception()`，观察它会抛什么。

预期输出：

```text
worker 开始
取消前 done = False
worker 内部收到取消
worker finally 清理
外部收到 CancelledError
取消后 done = True cancelled = True
对 cancelled task 调 exception() 会抛 CancelledError
```

自检：

- `done()` 和 `cancelled()` 分别表示什么？
- 为什么 `CancelledError` 不能用普通 `except Exception` 吞掉？
- `cancel()` 后如果不再 `await task`，会有什么风险？

## Step 5：Semaphore 限制并发

目标：最多同时运行两个协程。

要求：

- 写 `async def worker(name, sem)`：
  - `async with sem:`
  - 打印 `开始`，`await asyncio.sleep(0.1)`，打印 `结束`。
- 在 `main` 里创建 `sem = asyncio.Semaphore(2)`。
- 用列表推导创建 4 个 `asyncio.create_task(...)`。
- 按顺序 `await` 每个 task。

预期输出（顺序可能略有变化）：

```text
worker-0 开始
worker-1 开始
worker-0 结束
worker-1 结束
worker-2 开始
worker-3 开始
worker-2 结束
worker-3 结束
```

自检：把 `Semaphore(2)` 改成 `Semaphore(1)`，观察输出变化。

## Step 6：wait_for / timeout

目标：给一个等待设置上限。

要求：

- 在 `main` 里用 `asyncio.wait_for(asyncio.sleep(1), timeout=0.1)`。
- 捕获 `asyncio.TimeoutError`，打印 `wait_for 超时`。
- 再用 `async with asyncio.timeout(0.1):` 包住 `await asyncio.sleep(1)`。
- 捕获 `TimeoutError`，打印 `asyncio.timeout 超时`。

预期输出：

```text
wait_for 超时
asyncio.timeout 超时
```

自检：超时后内部的 `sleep` 还会继续吗？

## Step 7：组装

把 Step 1–6 写成独立函数，在 `main()` 里按顺序调用：

```python
async def main():
    await step1()
    await step2()
    ...
```

验收：一次运行输出全部步骤，且顺序稳定。

## 最终自检

- [ ] 能解释 `async for` 和 `for` 的区别
- [ ] 能解释 `Queue` 为什么需要 `None` 哨兵
- [ ] 能解释 `create_task` 和直接 `await` 的区别
- [ ] 能解释 `done()`、`cancelled()`、`exception()` 的区别
- [ ] 能解释 `Semaphore` 和 `Lock` 的区别
- [ ] 能解释 `wait_for` 超时后内部协程发生了什么

卡住时先贴出你当前这一步的代码和报错，不要跳步。
