"""运行控制：按 run_id 取消正在执行的对话轮次。

归属校验回表查询；取消只对本进程登记中的 Task 生效（单副本假设，
见 services/run_registry）。运行已结束或尚未开始执行时返回 409。
"""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool

from app.services.history import run_owner_and_status
from app.services.runs.run_registry import request_cancel
from ..core.deps import Principal, current_principal

router = APIRouter()


@router.post("/runs/{run_id}/cancel")
async def cancel_run(
    run_id: str,
    principal: Principal = Depends(current_principal),
):
    """取消自己的运行；未登录由依赖层给 401，非本人 403，未命中 409。"""
    # DB 
    # run_in_threadpool: 同步 DB 查询放线程池，避免阻塞事件循环
    # run_in_threadpool 将数据查询推入工作线程池，在 await 时让出控制权，让事件循环照常调度其他协程，查完再将结果送回主线程
    meta = await run_in_threadpool(run_owner_and_status, run_id)
    if meta is None:
        raise HTTPException(404, "运行不存在")
    owner_key, _ = meta
    if owner_key != principal.owner_key:
        raise HTTPException(403, "无权取消该运行")
    # request_cancel 内含 Task.cancel()，必须留在事件循环线程执行
    if not request_cancel(run_id):
        raise HTTPException(409, "运行已结束或无法取消")
    return {"ok": True, "run_id": run_id}
