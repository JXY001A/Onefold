"""配额计算：累计游客轮次、自然日轮次、游客文档与注册 IP 限。

口径：
- 一轮 = 一次「提问 → 回答结束」，即 runs 表的一行；
- 自然日按 Asia/Shanghai 计算，存库比较时统一转 UTC；
- 游客累计与 member 日限分开，避免注册后历史被清零。
"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from ...db import SessionLocal
from ...models import Conversation, Document, Run, User, as_utc

SHANGHAI = ZoneInfo("Asia/Shanghai")


def _day_bounds(now: datetime | None = None) -> tuple[datetime, datetime]:
    """返回上海自然日的 UTC 起止时间；结束时间不含当天。"""
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    local = current.astimezone(SHANGHAI)
    start_local = local.replace(hour=0, minute=0, second=0, microsecond=0)
    end_local = start_local + timedelta(days=1)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def _run_count(*conditions) -> int:
    # conditions 装的是 SQLAlchemy 比较表达式对象（如 Run.started_at >= start），不是 bool：
    # 列属性重载了比较运算符，比较的结果是一段 SQL 条件，真正的过滤发生在数据库端。
    # where(*conditions) 收到多个条件时自动按 AND 拼接，调用方只需决定“筛什么”，不必拼 SQL。
    # 条件之间不能用 and/or 连接：and 会强制把左操作数转成布尔值，
    # 而这类表达式没有实现 __bool__，会直接抛 TypeError；需要组合时用 & | ~ 并加括号。
    db = SessionLocal()
    try:
        stmt = select(func.count(Run.id)).where(*conditions)
        # scalar_one ：结果集必须恰好是一行一列”，并取出那个值
        return int(db.execute(stmt).scalar_one())
    finally:
        db.close()


def rounds_used(owner_key: str) -> int:
    """该身份已消耗的对话轮数（含失败/中断——用了就算）。"""
    db = SessionLocal()
    try:
        stmt = (
            select(func.count(Run.id))
            .join(Conversation, Run.conversation_id == Conversation.id)
            .where(Conversation.owner_key == owner_key)
        )
        return int(db.execute(stmt).scalar_one())
    finally:
        db.close()


def rounds_today(owner_key: str) -> int:
    start, end = _day_bounds()
    return _run_count(
        Run.owner_key == owner_key,
        Run.started_at >= start,
        Run.started_at < end,
    )


def first_day_rounds(owner_key: str, created_at: datetime | None) -> int:
    """注册所在上海自然日的轮次；用于新账号首日额度。"""
    if created_at is None:
        return 0
    local = as_utc(created_at).astimezone(SHANGHAI)
    start_local = local.replace(hour=0, minute=0, second=0, microsecond=0)
    end_local = start_local + timedelta(days=1)
    return _run_count(
        Run.owner_key == owner_key,
        Run.started_at >= start_local.astimezone(timezone.utc),
        Run.started_at < end_local.astimezone(timezone.utc),
    )


def global_rounds_today() -> int:
    start, end = _day_bounds()
    # 实参本身是表达式：先求值成 SQL 条件对象再传入，结果不是 True/False；
    # 两个条件并列传入 _run_count 即 AND 关系，不要改写成 and 连接（原因见 _run_count）。
    return _run_count(Run.started_at >= start, Run.started_at < end)


def docs_today(owner_key: str) -> int:
    start, end = _day_bounds()
    db = SessionLocal()
    try:
        stmt = select(func.count(Document.id)).where(
            Document.owner_key == owner_key,
            Document.created_at >= start,
            Document.created_at < end,
        )
        return int(db.execute(stmt).scalar_one())
    finally:
        db.close()


def docs_today_by_ip(ip: str | None) -> int:
    if not ip:
        return 0
    start, end = _day_bounds()
    db = SessionLocal()
    try:
        stmt = select(func.count(Document.id)).where(
            Document.source_ip == ip,
            Document.created_at >= start,
            Document.created_at < end,
        )
        return int(db.execute(stmt).scalar_one())
    finally:
        db.close()


def registrations_today_by_ip(ip: str | None) -> int:
    if not ip:
        return 0
    start, end = _day_bounds()
    db = SessionLocal()
    try:
        stmt = select(func.count(User.id)).where(
            User.created_ip == ip,
            User.created_at >= start,
            User.created_at < end,
        )
        return int(db.execute(stmt).scalar_one())
    finally:
        db.close()
