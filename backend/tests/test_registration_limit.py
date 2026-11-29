"""注册 IP 日限：同一来源 IP 超过阈值后拒绝新账号。"""

from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import EmailCode, User

PASSWORD = "passw0rd123"


def _email() -> str:
    return f"{uuid4().hex[:10]}@example.com"


def _register(client: TestClient, email: str, headers: dict) -> object:
    got = client.post(
        "/api/auth/email-code",
        json={"email": email, "purpose": "register"},
        headers=headers,
    )
    assert got.status_code == 200, got.text
    return client.post(
        "/api/auth/register",
        json={"email": email, "code": got.json()["dev_code"], "password": PASSWORD},
        headers=headers,
    )


def test_register_ip_daily_limit(monkeypatch):
    monkeypatch.setattr(settings, "trust_proxy_headers", True)
    monkeypatch.setattr(settings, "register_ip_daily", 1)
    headers = {"X-Real-IP": "203.0.113.77"}
    emails = [_email(), _email()]
    try:
        with TestClient(app) as client:
            first = _register(client, emails[0], headers)
            assert first.status_code == 200, first.text

            second = _register(client, emails[1], headers)
            assert second.status_code == 429
            assert second.headers["X-Onefold-Code"] == "register_ip_limit"
    finally:
        with SessionLocal() as db:
            ids = [
                row[0]
                for row in db.execute(
                    select(User.id).where(User.email.in_(emails))
                ).all()
            ]
            if ids:
                db.execute(delete(User).where(User.id.in_(ids)))
            db.execute(delete(EmailCode).where(EmailCode.email.in_(emails)))
            db.commit()
