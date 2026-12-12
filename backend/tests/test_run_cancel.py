"""运行取消：pump 收尾、注册表命中与取消接口的归属/冲突语义。"""

import asyncio
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.api.chat import runs as runs_api
from app.db import SessionLocal
from app.main import app
from app.models import Run, User, now
from app.services.runs import run_registry
from app.services.runs.run_pump import cancellable_events

PASSWORD = "passw0rd123"


def _email() -> str:
    return f"{uuid4().hex[:10]}@example.com"


def _register(client: TestClient) -> str:
    email = _email()
    code = client.post("/api/auth/email-code", json={"email": email, "purpose": "register"})
    assert code.status_code == 200, code.text
    res = client.post(
        "/api/auth/register",
        json={"email": email, "code": code.json()["dev_code"], "password": PASSWORD},
    )
    assert res.status_code == 200, res.text
    return res.json()["id"]


def _run(owner: str) -> str:
    run_id = str(uuid4())
    with SessionLocal() as db:
        db.add(
            Run(
                id=run_id,
                user_id=owner.split(":", 1)[-1],
                owner_key=owner,
                turn_no=1,
                status="done",
                started_at=now(),
                ended_at=now(),
            )
        )
        db.commit()
    return run_id


@pytest.mark.asyncio
async def test_pump_can_be_cancelled_and_registry_unregisters():
    """取消登记中的 Task：队列收到结束哨兵、task 标记 cancelled、登记被注销。"""

    class SlowRuntime:
        async def run(self, **_kwargs):
            yield {"type": "token", "data": {"delta": "a"}}
            await asyncio.sleep(60)

    async with cancellable_events(SlowRuntime(), run_id="run-cancel-1") as (queue, task):
        assert (await queue.get())["type"] == "token"
        assert run_registry.request_cancel("run-cancel-1") is True
        # 取消后 pump 放哨兵，消费侧据此退出循环
        assert await queue.get() is None
        with pytest.raises(asyncio.CancelledError):
            await task
    # 上下文退出必须注销：再次取消不再命中
    assert run_registry.request_cancel("run-cancel-1") is False


def test_cancel_api_scopes_and_conflicts(monkeypatch):
    with TestClient(app) as anon:
        # 无身份：依赖层直接 401，不进入归属判断
        assert anon.post("/api/runs/whatever/cancel").status_code == 401

    with TestClient(app) as client:
        uid = _register(client)
        owner = f"user:{uid}"
        mine = _run(owner)
        foreign = _run("user:someone-else")
        try:
            assert client.post("/api/runs/not-exist/cancel").status_code == 404
            assert client.post(f"/api/runs/{foreign}/cancel").status_code == 403
            # 已结束（注册表里没有登记）→ 409
            assert client.post(f"/api/runs/{mine}/cancel").status_code == 409

            # 命中登记中的任务 → 200；真实 Task 的取消由上面的 pump 测试覆盖
            monkeypatch.setattr(runs_api, "request_cancel", lambda _: True)
            ok = client.post(f"/api/runs/{mine}/cancel")
            assert ok.status_code == 200
            assert ok.json() == {"ok": True, "run_id": mine}
        finally:
            with SessionLocal() as db:
                db.execute(delete(Run).where(Run.id.in_([mine, foreign])))
                db.execute(delete(User).where(User.id == uid))
                db.commit()
