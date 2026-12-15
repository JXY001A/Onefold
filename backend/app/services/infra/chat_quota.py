"""聊天配额判定：把角色、日限、首日限与全站保险丝收在一处。

路由只负责把结果转成 HTTP 错误或 SSE error，不在这里拼文案之外的状态。
"""

from datetime import datetime, timezone

from ...config import settings
from ...models import as_utc
from ...roles import Role
from .quota import SHANGHAI, first_day_rounds, global_rounds_today, rounds_today, rounds_used


def chat_quota_denied(
    *,
    role: str,
    owner_key: str,
    created_at: datetime | None,
) -> tuple[int, str, str] | None:
    """返回 (HTTP 状态, 机器码, 文案)；None 表示可以继续。"""
    # 游客超出轮次则直接禁用
    if role == Role.GUEST and rounds_used(owner_key) >= settings.guest_max_rounds:
        return 403, "guest_quota", f"免费体验 {settings.guest_max_rounds} 轮已用完，注册后继续"
    # 全站每日调用超过  settings.global_daily_rounds 轮数则禁用
    if global_rounds_today() >= settings.global_daily_rounds:
        return 429, "global_daily_quota", "今日全站额度已用完，请明天再试"
    if role == Role.MEMBER:
        created = as_utc(created_at) if created_at else None
        current = datetime.now(timezone.utc)
        # 首日限按注册当天（Asia/Shanghai 自然日）生效；跨天后按每日额度重新计算
        same_local_day = bool(
            created
            and created.astimezone(SHANGHAI).date() == current.astimezone(SHANGHAI).date()
        )
        if same_local_day:
            # 新账号首日额度超出则禁用
            if first_day_rounds(owner_key, created) >= settings.member_first_day_rounds:
                return 403, "member_first_day_quota", "新账号今日体验额度已用完，请明天再试"
        elif rounds_today(owner_key) >= settings.member_daily_rounds:
            return 403, "member_daily_quota", "今日额度已用完，请明天再试"
    return None
