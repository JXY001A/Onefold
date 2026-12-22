"""沙箱执行配额：按 Asia/Shanghai 自然日计数，防短时间刷代码。

配置为 0 表示不限制；当前为进程内计数，单副本假设与其他信号量一致。
"""

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from ...config import settings


class SandboxQuotaError(RuntimeError):
    pass


_SHANGHAI = ZoneInfo("Asia/Shanghai")
# owner_key -> (本地自然日, 当日已执行次数)
_usage: dict[str, tuple[str, int]] = {}


# 当前本地自然日
def _local_day(now: datetime | None = None) -> str:
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return current.astimezone(_SHANGHAI).date().isoformat()


# 检测当前的运行额度是还有
# 游客： 100次/日
# 登录用户：1000次/日
def check(owner_key: str, guest: bool, *, now: datetime | None = None) -> None:
    limit = (
        settings.sandbox_guest_max_runs_per_day
        if guest
        else settings.sandbox_max_runs_per_day
    )
    if limit <= 0:
        return
    day = _local_day(now)
    recorded_day, count = _usage.get(owner_key, (day, 0))
    if recorded_day != day:
        count = 0
    if count >= limit:
        raise SandboxQuotaError(f"今日代码执行次数已达上限（{limit} 次），请明天再试")
    _usage[owner_key] = (day, count + 1)
