# asyncio 分步实战（自己手写版）

> 一个文件 `asyncio_demo.py`，按 Step 1→7 逐步替换/追加。  
> 每步给代码、代码含义、预期输出；不要一次复制到底。

## Step 1：async def + asyncio.run

```python
import asyncio

async def hello():
    print("开始")
    await asyncio.sleep(0.1)  # 挂起当前协程，让事件循环去干别的
    print("结束")

# async def 只是定义协程；asyncio.run 才真正创建事件循环并执行
asyncio.run(hello())
```

输出：

```text
开始
结束
```

## Step 2：async generator + async for

```python
import asyncio

async def producer():
    for i in range(3):
        await asyncio.sleep(0.05)
        yield f"token-{i}"  # 产出后暂停，下次迭代继续

async def main():
    async for event in producer():  # 异步迭代，等下一个值
        print(event)

asyncio.run(main())
```

输出：

```text
token-0
token-1
token-2
```

## Step 3：Queue + Task + 结束哨兵

```python
async def pump(queue):
    async for event in producer():
        queue.put_nowait(event)  # 无界队列不等待，消费慢会积压
    queue.put_nowait(None)  # 队列没有 EOF，用 None 表示结束

async def main():
    queue = asyncio.Queue()
    task = asyncio.create_task(pump(queue))  # 变成后台任务，立刻返回句柄
    print("任务刚创建：done =", task.done())
    while (event := await queue.get()) is not None:  # 队空时挂起等待
        print("消费者收到：", event)
    await task
    print("生产者结束：done =", task.done())

asyncio.run(main())
```

输出：

```text
任务刚创建：done = False
消费者收到： token-0
消费者收到： token-1
消费者收到： token-2
生产者结束：done = True
```

## Step 4：create_task + cancel + done

```python
async def slow_worker():
    print("worker 开始")
    try:
        await asyncio.sleep(10)
    except asyncio.CancelledError:
        print("worker 内部收到取消")
        raise  # 必须重新抛出，不能当普通异常吞掉
    finally:
        print("worker finally 清理")

async def main():
    task = asyncio.create_task(slow_worker())
    await asyncio.sleep(0.1)
    print("取消前 done =", task.done())
    task.cancel()  # 在下一个 await 点注入 CancelledError
    try:
        await task
    except asyncio.CancelledError:
        print("外部收到 CancelledError")
    print("取消后 done =", task.done(), "cancelled =", task.cancelled())
    try:
        task.exception()  # 已取消的 Task 会再次抛 CancelledError
    except asyncio.CancelledError:
        print("对 cancelled task 调 exception() 会抛 CancelledError")

asyncio.run(main())
```

输出：

```text
worker 开始
取消前 done = False
worker 内部收到取消
worker finally 清理
外部收到 CancelledError
取消后 done = True cancelled = True
对 cancelled task 调 exception() 会抛 CancelledError
```

## Step 5：Semaphore 限制并发

```python
async def worker(name, sem):
    async with sem:  # 同时最多 2 个协程进入
        print(f"{name} 开始")
        await asyncio.sleep(0.1)
        print(f"{name} 结束")

async def main():
    sem = asyncio.Semaphore(2)
    tasks = [asyncio.create_task(worker(f"worker-{i}", sem)) for i in range(4)]
    for task in tasks:
        await task  # 任务已在并发运行，这里只是等待收尾

asyncio.run(main())
```

输出（顺序可能略有变化）：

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

## Step 6：wait_for / asyncio.timeout

```python
async def main():
    try:
        await asyncio.wait_for(asyncio.sleep(1), timeout=0.1)  # 超时取消内部等待
    except asyncio.TimeoutError:
        print("wait_for 超时")

    try:
        async with asyncio.timeout(0.1):  # 上下文管理器版本
            await asyncio.sleep(1)
    except TimeoutError:
        print("asyncio.timeout 超时")

asyncio.run(main())
```

输出：

```text
wait_for 超时
asyncio.timeout 超时
```

## Step 7：组装

把前面各步写成独立函数，用一个 `main` 顺序调用：

```python
async def main():
    await queue_demo()
    await cancel_demo()
    await semaphore_demo()
    await timeout_demo()

asyncio.run(main())
```
最终自检：
- [ ] `async for` 和普通 `for` 的区别
- [ ] Queue 为什么需要 `None` 哨兵
- [ ] `create_task` 和直接 `await` 的区别
- [ ] `done()`、`cancelled()`、`exception()` 的区别
- [ ] Semaphore 和 Lock 的区别
- [ ] 超时后内部协程发生了什么
