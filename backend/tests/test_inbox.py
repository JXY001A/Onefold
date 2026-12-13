"""通用消息盒子：提取后写入、未读真源、已读与 owner 隔离。"""

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.main import app
from app.services.inbox import publish
from app.services.memory import apply_extraction
from tests.conftest import cleanup_owner


def _publish(owner_key: str, dedupe_key: str, title: str = "系统通知") -> bool:
    with SessionLocal() as db:
        created = publish(
            db,
            owner_key=owner_key,
            owner_kind=owner_key.split(":", 1)[0],
            type="system.notice",
            title=title,
            body="仅用于测试的消息",
            dedupe_key=dedupe_key,
        )
        db.commit()
        return created


def test_memory_extraction_publishes_inbox_and_read_flow():
    with TestClient(app) as client:
        assert client.post("/api/auth/guest").status_code == 200
        owner = f"guest:{client.cookies['guest_id']}"
        try:
            apply_extraction(
                owner,
                "run-inbox",
                [{"category": "preference", "key": "units", "value": "公制", "text": "偏好：公制单位"}],
                [{"category": "project", "text": "正在整理求职作品集"}],
                conversation_id="conv-inbox",
                job_id="job-inbox",
            )

            page = client.get("/api/inbox").json()
            assert page["unread"] == 1
            assert len(page["items"]) == 1
            message = page["items"][0]
            assert message["type"] == "memory.extracted"
            assert message["read_at"] is None
            assert len(message["payload"]["items"]) == 2
            assert client.get("/api/inbox/unread").json()["unread"] == 1

            read = client.post("/api/inbox/read", json={"ids": [message["id"]]})
            assert read.json()["updated"] == 1
            assert client.get("/api/inbox/unread").json()["unread"] == 0
        finally:
            cleanup_owner(owner)


def test_inbox_dedupe_pagination_and_owner_isolation():
    with TestClient(app) as first, TestClient(app) as second:
        assert first.post("/api/auth/guest").status_code == 200
        assert second.post("/api/auth/guest").status_code == 200
        owner_a = f"guest:{first.cookies['guest_id']}"
        owner_b = f"guest:{second.cookies['guest_id']}"
        try:
            assert _publish(owner_a, "same") is True
            assert _publish(owner_a, "same") is False
            assert _publish(owner_a, "second", "第二条") is True
            _publish(owner_b, "other")

            page = first.get("/api/inbox?limit=1").json()
            assert page["unread"] == 2
            assert page["next_before"] == page["items"][0]["seq"]
            older = first.get(f"/api/inbox?limit=10&before_seq={page['next_before']}").json()
            assert len(older["items"]) == 1
            assert older["items"][0]["body"] == "仅用于测试的消息"

            assert first.post("/api/inbox/read-all").json()["updated"] == 2
            assert first.get("/api/inbox/unread").json()["unread"] == 0
            assert second.get("/api/inbox").json()["unread"] == 1
        finally:
            cleanup_owner(owner_a)
            cleanup_owner(owner_b)
