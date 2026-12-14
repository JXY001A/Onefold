"""沙箱执行配额：单进程滑动窗口，防止短时间刷代码。"""

from collections import deque
from time import monotonic

from ...config import settings


class SandboxQuotaError(RuntimeError):
    pass


_events: dict[str, deque[float]] = {}


def check(owner_key: str, guest: bool) -> None:
    limit = (
        settings.sandbox_guest_max_runs_per_hour
        if guest
        else settings.sandbox_max_runs_per_hour
    )
    now = monotonic()
    bucket = _events.setdefault(owner_key, deque())
    while bucket and now - bucket[0] > 3600:
        bucket.popleft()
    if len(bucket) >= limit:
        raise SandboxQuotaError("代码执行次数已达本小时上限，请稍后再试")
    bucket.append(now)
