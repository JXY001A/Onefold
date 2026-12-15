"""进程内运行注册表：按 run_id 索引正在执行的 asyncio.Task，供取消接口使用。

与 GLOBAL_SEM 一样是进程内对象，只适用于单副本部署：
取消请求必须命中执行该 run 的进程，多副本时其余副本查不到登记、只能返回冲突。
run 结束（正常/取消/异常）必须注销，否则字典会一直持有已完成的 Task。
"""

import asyncio

_RUNNING: dict[str, asyncio.Task] = {}


def register_run(run_id: str, task: asyncio.Task) -> None:
    """chat 的 gen() 启动 pump 后登记；随后 meta 事件才把 run_id 下发给前端。"""
    _RUNNING[run_id] = task


def unregister_run(run_id: str) -> None:
    """本轮收尾时调用，防止 Task 引用泄漏。"""
    _RUNNING.pop(run_id, None)


def has_active_run(run_id: str) -> bool:
    """该 run 是否仍在当前进程执行中。"""
    task = _RUNNING.get(run_id)
    return task is not None and not task.done()


def request_cancel(run_id: str) -> bool:
    """取消注册中的 run，返回是否命中。

    Task.cancel 不是线程安全的，只能在事件循环线程里调用——
    取消接口必须写成 async def，不能丢进线程池。
    """
    task = _RUNNING.get(run_id)
    if task is None or task.done():
        return False
    task.cancel()
    return True
