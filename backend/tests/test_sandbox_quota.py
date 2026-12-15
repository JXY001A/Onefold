"""沙箱执行配额：按上海自然日计数，支持 0 表示不限制。"""

from datetime import datetime, timezone

import pytest

from app.config import settings
from app.services.sandbox import quota


@pytest.fixture(autouse=True)
def _clean_quota():
    quota._usage.clear()
    yield
    quota._usage.clear()


def test_sandbox_daily_quota_defaults():
    assert settings.sandbox_max_runs_per_day == 1000
    assert settings.sandbox_guest_max_runs_per_day == 100


def test_sandbox_quota_resets_next_local_day(monkeypatch):
    monkeypatch.setattr(settings, "sandbox_max_runs_per_day", 2)
    monkeypatch.setattr(settings, "sandbox_guest_max_runs_per_day", 1)
    day1 = datetime(2026, 12, 15, 3, 0, tzinfo=timezone.utc)  # 上海 12-15 11:00
    day2 = datetime(2026, 12, 15, 16, 0, tzinfo=timezone.utc)  # 上海 12-16 00:00

    quota.check("user:u1", False, now=day1)
    quota.check("user:u1", False, now=day1)
    with pytest.raises(quota.SandboxQuotaError) as exc:
        quota.check("user:u1", False, now=day1)
    assert "今日代码执行次数已达上限（2 次）" in str(exc.value)

    quota.check("guest:g1", True, now=day1)
    with pytest.raises(quota.SandboxQuotaError):
        quota.check("guest:g1", True, now=day1)

    # 跨到上海自然日 00:00 后额度重置
    quota.check("user:u1", False, now=day2)
    quota.check("guest:g1", True, now=day2)


def test_sandbox_quota_zero_means_unlimited(monkeypatch):
    monkeypatch.setattr(settings, "sandbox_max_runs_per_day", 0)
    monkeypatch.setattr(settings, "sandbox_guest_max_runs_per_day", 0)
    now = datetime(2026, 12, 15, 3, 0, tzinfo=timezone.utc)
    for _ in range(20):
        quota.check("user:u1", False, now=now)
        quota.check("guest:g1", True, now=now)
