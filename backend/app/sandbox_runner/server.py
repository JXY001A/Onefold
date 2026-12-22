"""sandbox-runner 内部 HTTP：只接受 app 的 token，串行执行一次性容器。"""

from __future__ import annotations

import asyncio
import secrets
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from app.config import settings
from .docker_exec import SandboxRunError, run_sandbox
from .runtime_paths import cleanup_workspaces

# 并发槽：限制同时运行的一次性容器数（单副本靠进程内信号量限流，不扩副本）
# 例：sandbox_concurrency=2 时同时最多跑 2 个容器，第 3 个请求在 /run 里排队
_sem = asyncio.Semaphore(settings.sandbox_concurrency)


async def _cleanup_loop():
    # 每小时清理一次过期工作区；cleanup_workspaces 是同步磁盘扫描，同样丢线程池
    while True:
        await asyncio.sleep(3600)
        await run_in_threadpool(cleanup_workspaces)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # 随服务启动后台清理任务，进程退出时取消
    task = asyncio.create_task(_cleanup_loop())
    yield
    task.cancel()


app = FastAPI(title="Onefold sandbox runner", lifespan=lifespan)


class RunIn(BaseModel):
    mode: Literal["user", "guest"]
    owner_key: str
    conversation_id: str
    skill_ids: list[str] = Field(default_factory=list)
    kind: Literal["code", "skill_script"]
    language: str | None = None
    code: str | None = None
    skill_id: str | None = None
    script: str | None = None
    args: list[str] = Field(default_factory=list)
    run_id: str | None = None
    timeout_s: int | None = None


@app.get("/healthz")
def healthz():
    # 不仅检查 HTTP 进程存活，还要确认容器能访问宿主机 Docker socket；
    # 否则部署探活会被“进程活着但无法创建沙箱子容器”误判为健康。
    try:
        import docker

        docker.from_env().ping()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(503, f"sandbox runner docker unavailable: {exc}") from exc
    return {"ok": True, "concurrency": settings.sandbox_concurrency}


@app.post("/run")
async def run(
    body: RunIn,
    x_sandbox_token: str = Header(default=""),
):
    # 只接受 app 携带的内部 token（常量时间比较防时序攻击），拒绝外部直接调用
    if not settings.sandbox_runner_token or not secrets.compare_digest(
        x_sandbox_token, settings.sandbox_runner_token
    ):
        raise HTTPException(401, "invalid sandbox token")
    # 并发槽满时排队等待，超过 sandbox_queue_timeout_s 抛 429，避免请求无限堆积
    # 例：槽位 2 个都占着，第 3 个请求最多等 sandbox_queue_timeout_s 秒
    try:
        await asyncio.wait_for(
            _sem.acquire(), timeout=settings.sandbox_queue_timeout_s
        )
    except asyncio.TimeoutError as exc:
        raise HTTPException(429, "代码沙箱排队超时") from exc
    try:
        # run_sandbox 是同步阻塞函数（docker SDK 建容器、等执行、收日志，耗时几秒到几十秒），
        # 必须丢线程池执行，否则卡死事件循环：/healthz 探活超时、其他请求全被堵住
        # 例：run_in_threadpool(run_sandbox, {...}) ≈ await asyncio.to_thread(run_sandbox, {...})
        # run_in_threadpool ：把一个同步函数丢进线程池执行，返回一个可 await 的结果
        return await run_in_threadpool(run_sandbox, body.model_dump())
    except SandboxRunError as exc:
        raise HTTPException(400, str(exc)) from exc
    finally:
        # 无论成功、超时还是异常都要归还并发槽，否则槽位泄漏后后续请求永远排队
        _sem.release()
