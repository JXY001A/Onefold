"""后台基础数据接口：用户 IP/归属地、活跃趋势与明细、审计日志与权限守卫。"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import AuditLog, IpGeoCache, User, Visit


def _token_for(uid: str) -> str:
    issued = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": uid, "iat": issued, "exp": issued + timedelta(hours=1)},
        settings.jwt_secret,
        algorithm="HS256",
    )


def _client_for(uid: str) -> TestClient:
    client = TestClient(app)
    client.cookies.set("access_token", _token_for(uid))
    return client


def test_admin_users_activity_and_audit(monkeypatch):
    admin_id, member_id, target_id = str(uuid4()), str(uuid4()), str(uuid4())
    visit_ids = [str(uuid4()), str(uuid4())]
    audit_id = str(uuid4())
    now_utc = datetime.now(timezone.utc)
    calls = {"n": 0}

    def fake_fetch(ips: list[str]) -> dict[str, str]:
        calls["n"] += 1
        return {ip: "美国 · 弗吉尼亚州 · Ashburn" for ip in ips}

    monkeypatch.setattr("app.services.infra.geoip._fetch_locations", fake_fetch)
    with SessionLocal() as db:
        db.add_all(
            [
                User(
                    id=admin_id,
                    username="admin-insight",
                    email=f"{admin_id}@example.com",
                    password_hash="x",
                    role="superadmin",
                    status="active",
                    created_ip="127.0.0.1",
                ),
                User(
                    id=member_id,
                    username="member-insight",
                    email=f"{member_id}@example.com",
                    password_hash="x",
                    role="member",
                    status="active",
                    created_ip="93.184.216.34",
                ),
                User(
                    id=target_id,
                    username="target-insight",
                    email=f"{target_id}@example.com",
                    password_hash="x",
                    role="member",
                    status="active",
                ),
            ]
        )
        db.flush()
        db.add_all(
            [
                Visit(
                    id=visit_ids[0],
                    owner_key=f"user:{admin_id}",
                    kind="user",
                    ip="127.0.0.1",
                    user_agent="UA",
                    device="desktop",
                    os="macOS",
                    browser="Chrome",
                    entry_path="/chat",
                    entered_at=now_utc - timedelta(minutes=5),
                    last_active_at=now_utc - timedelta(minutes=4),
                    duration_s=60,
                ),
                Visit(
                    id=visit_ids[1],
                    owner_key=f"user:{member_id}",
                    kind="user",
                    ip="93.184.216.34",
                    user_agent="UA",
                    device="desktop",
                    os="macOS",
                    browser="Chrome",
                    entry_path="/skills",
                    entered_at=now_utc - timedelta(hours=1),
                    last_active_at=now_utc - timedelta(minutes=50),
                    duration_s=120,
                ),
            ]
        )
        db.add(
            AuditLog(
                id=audit_id,
                user_id=admin_id,
                action="role_change",
                target=target_id,
                detail_json={"from": "member", "to": "admin"},
                ip="93.184.216.34",
                created_at=now_utc,
            )
        )
        db.commit()

    try:
        admin = _client_for(admin_id)
        users = {row["id"]: row for row in admin.get("/api/admin/users").json()}
        assert users[admin_id]["created_location"] == "本机/内网"
        assert users[member_id]["created_location"] == "美国 · 弗吉尼亚州 · Ashburn"
        assert users[admin_id]["last_active_at"] is not None
        assert calls["n"] == 1

        # 已写入缓存的公网 IP 不再请求外部接口
        admin.get("/api/admin/users")
        assert calls["n"] == 1

        trend = admin.get("/api/admin/active-users/trend?granularity=day").json()
        assert len(trend["buckets"]) == 30
        today = trend["buckets"][-1]
        assert today["active_users"] >= 2 and today["visits"] >= 2
        assert trend["summary"]["active_users"] >= 2

        details = admin.get(
            "/api/admin/active-users/details",
            params={"start": today["start"], "end": today["end"]},
        ).json()
        detail_by_id = {row["user_id"]: row for row in details}
        assert detail_by_id[admin_id]["location"] == "本机/内网"
        assert detail_by_id[member_id]["location"] == "美国 · 弗吉尼亚州 · Ashburn"
        assert detail_by_id[member_id]["visits"] == 1

        assert len(admin.get("/api/admin/active-users/trend?granularity=week").json()["buckets"]) == 12
        assert len(admin.get("/api/admin/active-users/trend?granularity=month").json()["buckets"]) == 12
        assert admin.get("/api/admin/active-users/trend?granularity=year").status_code == 400

        logs = admin.get("/api/admin/audit-logs?limit=50").json()
        entry = next(row for row in logs if row["id"] == audit_id)
        assert entry["actor_username"] == "admin-insight"
        assert entry["target_username"] == "target-insight"
        assert entry["detail"] == {"from": "member", "to": "admin"}
        assert entry["ip_location"] == "美国 · 弗吉尼亚州 · Ashburn"

        member = _client_for(member_id)
        assert member.get("/api/admin/users").status_code == 403
        assert member.get("/api/admin/active-users/trend").status_code == 403
        assert member.get("/api/admin/audit-logs").status_code == 403
    finally:
        with SessionLocal() as db:
            db.execute(delete(Visit).where(Visit.id.in_(visit_ids)))
            db.execute(delete(AuditLog).where(AuditLog.id == audit_id))
            db.execute(delete(IpGeoCache).where(IpGeoCache.ip.in_(["93.184.216.34", "127.0.0.1"])))
            db.execute(delete(User).where(User.id.in_([admin_id, member_id, target_id])))
            db.commit()
