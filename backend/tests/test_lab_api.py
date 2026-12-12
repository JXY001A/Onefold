"""Lab API：guest 拒绝、owner 隔离、详情与同任务 Diff。"""

import json
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.db import SessionLocal
from app.main import app
from app.models import Run, Trace, User, now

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


def _run(owner: str, task: str, max_steps: int = 3) -> str:
    run_id = str(uuid4())
    spec = {
        "model": "deepseek-flash",
        "tools": [],
        "max_steps": max_steps,
        "history": {"enabled": False, "turns": 0},
        "memory": {"enabled": False},
        "retrieval": {"enabled": True, "top_k": 5, "rerank": False},
    }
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
                task_hash=task,
                spec_preset="experiment",
                spec_json=json.dumps(spec),
                tokens_in=10,
                tokens_out=5,
            )
        )
        db.add(
            Trace(
                id=str(uuid4()),
                run_id=run_id,
                step=1,
                kind="model",
                name="deepseek-flash",
                started_at=now(),
                elapsed_ms=10,
                tokens_in=10,
                tokens_out=5,
                visibility="owner",
                meta_json='{"estimated": false}',
            )
        )
        db.commit()
    return run_id


def test_lab_requires_login_and_scopes_runs():
    with TestClient(app) as guest:
        assert guest.post("/api/auth/guest").status_code == 200
        assert guest.get("/api/lab/runs").status_code == 403

    with TestClient(app) as client:
        uid = _register(client)
        owner = f"user:{uid}"
        left = _run(owner, "same-task", 3)
        right = _run(owner, "same-task", 10)
        foreign = _run("user:someone-else", "same-task")
        try:
            listed = client.get("/api/lab/runs").json()
            assert {row["id"] for row in listed} == {left, right}

            detail = client.get(f"/api/lab/runs/{left}")
            assert detail.status_code == 200
            assert detail.json()["run"]["spec_preset"] == "experiment"
            assert detail.json()["trace"][0]["kind"] == "model"

            assert client.get(f"/api/lab/runs/{foreign}").status_code == 404

            diff = client.get(f"/api/lab/runs/diff?left={left}&right={right}")
            assert diff.status_code == 200
            assert diff.json()["comparable"] is True
            assert any(section["section"] == "spec" for section in diff.json()["sections"])
        finally:
            with SessionLocal() as db:
                ids = [left, right, foreign]
                db.execute(delete(Trace).where(Trace.run_id.in_(ids)))
                db.execute(delete(Run).where(Run.id.in_(ids)))
                db.execute(delete(User).where(User.id == uid))
                db.commit()


def test_lab_diff_rejects_different_tasks():
    with TestClient(app) as client:
        uid = _register(client)
        owner = f"user:{uid}"
        left = _run(owner, "task-a")
        right = _run(owner, "task-b")
        try:
            res = client.get(f"/api/lab/runs/diff?left={left}&right={right}")
            assert res.status_code == 400
        finally:
            with SessionLocal() as db:
                db.execute(delete(Trace).where(Trace.run_id.in_([left, right])))
                db.execute(delete(Run).where(Run.id.in_([left, right])))
                db.execute(delete(User).where(User.id == uid))
                db.commit()
