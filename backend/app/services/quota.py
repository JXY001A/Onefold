"""配额计算：累计游客轮次、自然日轮次、游客文档与注册 IP 限。

口径：
- 一轮 = 一次「提问 → 回答结束」，即 runs 表的一行；
- 自然日按 Asia/Shanghai 计算，存库比较时统一转 UTC；
- 游客累计与 member 日限分开，避免注册后历史被清零。
"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from ..db import SessionLocal
from ..models import Conversation, Document, Run, User, as_utc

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
    db = SessionLocal()
    try:
        stmt = select(func.count(Run.id)).where(*conditions)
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
    """注册后 24 小时内的轮次；用于新账号首日额度。"""
    if created_at is None:
        return 0
    start = as_utc(created_at)
    end = start + timedelta(hours=24)
    return _run_count(
        Run.owner_key == owner_key,
        Run.started_at >= start,
        Run.started_at < end,
    )


def global_rounds_today() -> int:
    start, end = _day_bounds()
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
