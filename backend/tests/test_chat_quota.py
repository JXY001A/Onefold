"""聊天配额判定：游客、全站保险丝、member 首日与日限。"""

from datetime import datetime, timedelta, timezone

from app.config import settings
from app.services.infra import chat_quota


def _deny(monkeypatch, *, role: str, created_at=None, rounds=0, global_rounds=0,
          first_day=0, today=0):
    monkeypatch.setattr(chat_quota, "rounds_used", lambda _: rounds)
    monkeypatch.setattr(chat_quota, "global_rounds_today", lambda: global_rounds)
    monkeypatch.setattr(chat_quota, "first_day_rounds", lambda *_: first_day)
    monkeypatch.setattr(chat_quota, "rounds_today", lambda _: today)
    return chat_quota.chat_quota_denied(
        role=role, owner_key="user:u1", created_at=created_at
    )


def test_guest_cumulative_limit(monkeypatch):
    denied = _deny(monkeypatch, role="guest", rounds=20)
    assert denied[1] == "guest_quota"


def test_global_fuse_precedes_member_limit(monkeypatch):
    denied = _deny(monkeypatch, role="member", global_rounds=300)
    assert denied[0] == 429
    assert denied[1] == "global_daily_quota"


def test_member_first_day_limit(monkeypatch):
    denied = _deny(
        monkeypatch,
        role="member",
        created_at=datetime.now(timezone.utc),
        first_day=settings.member_first_day_rounds,
    )
    assert denied[1] == "member_first_day_quota"


def test_member_daily_limit_after_first_day(monkeypatch):
    denied = _deny(
        monkeypatch,
        role="member",
        created_at=datetime.now(timezone.utc) - timedelta(days=2),
        today=settings.member_daily_rounds,
    )
    assert denied[1] == "member_daily_quota"
