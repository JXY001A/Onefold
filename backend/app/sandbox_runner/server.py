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

_sem = asyncio.Semaphore(settings.sandbox_concurrency)


async def _cleanup_loop():
    while True:
        await asyncio.sleep(3600)
        await run_in_threadpool(cleanup_workspaces)


@asynccontextmanager
async def lifespan(_app: FastAPI):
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
    if not settings.sandbox_runner_token or not secrets.compare_digest(
        x_sandbox_token, settings.sandbox_runner_token
    ):
        raise HTTPException(401, "invalid sandbox token")
    try:
        await asyncio.wait_for(
            _sem.acquire(), timeout=settings.sandbox_queue_timeout_s
        )
    except asyncio.TimeoutError as exc:
        raise HTTPException(429, "代码沙箱排队超时") from exc
    try:
        return await run_in_threadpool(run_sandbox, body.model_dump())
    except SandboxRunError as exc:
        raise HTTPException(400, str(exc)) from exc
    finally:
        _sem.release()
