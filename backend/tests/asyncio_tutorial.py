import asyncio
from typing import final

# 基础协程用法
async def hello():
    print("hello开始")
    # 挂起当前协程，让出控制权
    await asyncio.sleep(1)
    print("hello结束")

async def world():
    print("world 开始")
    # 挂起当前协程，让出控制权
    await asyncio.sleep(0.1)
    print("world 结束")

async def main1():
    # 并发执行两个协程,将它们放在一个任务列表中，当 hello 挂起后，world 会立即执行
    await asyncio.gather(world(),hello())


# async generator 
async def producer():
    for i in range(3):
        await asyncio.sleep(0.5)
        # 产出后暂停，下次迭代继续
        yield f"token-{i}" 



async def main2():
    async for event in producer():# 异步迭代，等下一个值
        print(event)

# asyncio.run(main2())



# Queue + Task + 结束哨兵
async def pump(queue):
    async for event in producer():
        queue.put_nowait(event)
    queue.put_nowait(None)
    await asyncio.sleep(0.5)


async def main3():
    queue = asyncio.Queue()
    # pump(queue) 作为表达式传入，函数体不会立即执行。
    task = asyncio.create_task(pump(queue))
    print("任务刚创建：done =", task.done())

    while (event:=await queue.get()) is not None:
        print("消费者收到", event)
    await task
    print("任务已完成：done =", task.done())


# asyncio.run(main3())

# create_task + cancel + done
async def slow_worker():
    print("worker 开始")
    try:
        await asyncio.sleep(10)
    except asyncio.CancelledError:
        print("worker 内部被取消")
        raise
    finally:
        print("worker finally  清理")


async def main4():
    task = asyncio.create_task(slow_worker())
    await asyncio.sleep(0.5)
    print("取消前 done=", task.done())
    task.cancel()
    
    try:
        await task
    except asyncio.CancelledError:
        print("外部收到 CancelledError")
    
    print("取消后 done=", task.done(),"cancelled =", task.cancelled())

    try:
        task.exception(); # 对 cancelled task 调 exception() 会抛 CancelledError
    except asyncio.CancelledError:
        print("对 cancelled task 调 exception() 会抛 CancelledError")

# asyncio.run(main4())

# Semaphore 限制并发数量
async def worker(name, sem):
    async with sem:
        print(f"{name} 开始")
        await asyncio.sleep(0.1)
        print(f"{name} 结束")

async def main5():
    # 创建一个 semaphore，限制并发数量为 2
    sem = asyncio.Semaphore(1)
    tasks = [asyncio.create_task(worker(f"worker-{i}", sem)) for i in range(4)]
    for task in tasks:
        await task


# wait_for / asyncio.timeout

async def main6():
    try:
        await asyncio.wait_for(asyncio.sleep(1), timeout=0.1)
    except asyncio.TimeoutError:
        print("wait_for 超时")

    try:
        # 上下文管理器版本    
        async with asyncio.timeout(1.1):
            await asyncio.sleep(1)
    except asyncio.TimeoutError:
        print("asyncio.timeout 超时")

asyncio.run(main6())

