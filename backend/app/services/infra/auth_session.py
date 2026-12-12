"""登录态签发与身份载荷组装：JWT Cookie、昵称兜底、客户端 IP、游客配额。"""

import ipaddress
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
from fastapi import Request, Response
from sqlalchemy.orm import Session

from ...capabilities import capabilities_for_role
from ...config import settings
from ...models import User
from ...roles import OwnerKind, Role
from .quota import rounds_used


def set_auth_cookie(response: Response, user: User) -> None:
    """签发 JWT 并写入 HttpOnly Cookie。

    JWT 只放 sub / iat / exp：角色每次回表查，改角色/停用账号能立即生效；
    iat 用来和 users.password_changed_at 比较，改密后旧登录态自动作废。
    """
    issued = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            # subject: 用户 ID
            "sub": user.id,
            # issued at: 签发时间
            "iat": issued,
            # expires at: 过期时间
            "exp": issued + timedelta(hours=settings.jwt_ttl_hours),
        },
        settings.jwt_secret,
        algorithm="HS256",
    )
    response.set_cookie(
        "access_token",
        token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        max_age=settings.jwt_ttl_hours * 3600,
        path="/",
    )


def user_payload(user: User) -> dict:
    """登录用户的 /me 结构，注册、登录、/me 三处复用。"""
    return {
        "id": user.id,
        "kind": OwnerKind.USER,
        "role": user.role,
        "username": user.username,
        "email": user.email,
        "quota": None,
        "capabilities": capabilities_for_role(user.role),
    }


def guest_quota(role: str, owner_key: str) -> dict | None:
    """访客返回已用/上限轮次；登录用户无限量，返回 None。"""
    if role != Role.GUEST:
        return None
    return {
        "used": rounds_used(owner_key),
        "limit": settings.guest_max_rounds,
    }


def client_ip(request: Request) -> str | None:
    """取客户端 IP；生产只经 Caddy 时采信 X-Real-IP，否则看直连地址。

    X-Real-IP 可能被客户端伪造，因此必须受 TRUST_PROXY_HEADERS 开关控制；
    非法值直接丢弃，回退到 request.client.host。
    """
    if settings.trust_proxy_headers:
        forwarded = request.headers.get("X-Real-IP")
        if forwarded:
            candidate = forwarded.split(",")[0].strip()
            try:
                ipaddress.ip_address(candidate)
            except ValueError:
                pass
            else:
                return candidate.removeprefix("::ffff:")
    host = request.client.host if request.client else None
    return host.removeprefix("::ffff:") if host else None


def unique_username(db: Session, seed: str) -> str:
    """昵称兜底：取邮箱 @ 前部分，重名自动加 -2、-3…（username 唯一）。"""
    base = (seed.strip() or "user")[:32]
    candidate = base
    for i in range(2, 1000):
        if db.query(User.id).filter(User.username == candidate).first() is None:
            return candidate
        candidate = f"{base}-{i}"
    return f"{base}-{uuid4().hex[:6]}"