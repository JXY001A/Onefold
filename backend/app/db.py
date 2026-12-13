"""数据库连接层（SQLAlchemy 2.0）：PostgreSQL。

连接串由 settings.database_url 提供：
    postgresql+psycopg://user:pass@host:5432/db
"""

import logging
import time

from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings

logger = logging.getLogger("onefold.db")

engine = create_engine(settings.database_url, future=True)


# 创建 SessionLocal 类，每次调用  SessionLocal() 都会创建一个新的数据库会话 session
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def error_brief(exc: BaseException) -> str:
    """把异常压成一行。SQLAlchemy 的错误常带多行背景提示，日志里只需要首行原因。"""
    lines = str(exc).strip().splitlines()
    return lines[0] if lines else type(exc).__name__


_DB_WARN_INTERVAL_S = 60.0
_last_db_warn_at: dict[str, float] = {}


def warn_db_unavailable(scope: str, exc: BaseException) -> None:
    """数据库不可用告警：同一 scope 每分钟最多一条，避免轮询日志刷屏。"""
    now = time.monotonic()
    last = _last_db_warn_at.get(scope)
    if last is not None and now - last < _DB_WARN_INTERVAL_S:
        return
    _last_db_warn_at[scope] = now
    logger.warning("%s 数据库不可用（持续重试中）：%s", scope, error_brief(exc))


def init_db() -> bool:
    """建表兜底，返回是否连上数据库。

    数据库暂不可用时只告警不抛错：进程直接崩会连带拖垮整条链路，
    进程存活后 worker 轮询循环、Web 请求各自会重试，恢复即自愈。
    """
    from . import models  # noqa: F401

    try:
        Base.metadata.create_all(engine)
    except SQLAlchemyError as exc:
        logger.warning("数据库连接不可用，跳过建表：%s", error_brief(exc))
        return False
    return True
