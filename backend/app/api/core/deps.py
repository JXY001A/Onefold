"""请求身份解析：登录用户走 JWT，访客走 guest_id Cookie。"""

from dataclasses import dataclass
from datetime import datetime, timezone

import jwt
from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal, get_db
from app.models import GuestSession, User, as_utc
from app.roles import OwnerKind, Role, owner_key_for

# 角色取值见 app/roles.py 的 Role 枚举；权限比较一律用白名单（require_role），
# 不做"等级大小"比较，避免漏改。


@dataclass(frozen=True)
class Principal:
    """一次请求的身份：登录用户或独立访客。"""
    # 身份种类用 OwnerKind 枚举，与 owner_key 前缀共用同一词表
    kind: OwnerKind
    id: str
    # 有效角色：游客固定为 guest，登录用户取自 users.role
    role: str = Role.GUEST
    # 登录用户注册时间；新账号首日额度需要，游客为 None
    created_at: datetime | None = None

    # @property 是 Python 内置装饰器：作用是把方法包装成「属性」——调用时不写括号,看起来就像在读取一个数据字段,实际上背后执行的是方法。
    @property
    def lock_key(self) -> str:
        # 带上 kind 前缀，避免用户 id 与访客 id 意外碰撞
        return owner_key_for(self.kind, self.id)

    @property
    def user_id(self) -> str | None:
        return self.id if self.kind == OwnerKind.USER else None

    @property
    def owner_key(self) -> str:
        """业务归属键：会话、访问记录都按它归档（"user:xxx" / "guest:xxx"）。

        与 lock_key 取值相同，但语义不同：lock_key 用于并发锁，
        owner_key 用于「这条数据属于谁」。分开命名是为了将来加锁策略变化时不牵连数据归属。
        """
        return self.lock_key


def principal_from_request(request: Request, db: Session) -> Principal:
    """从请求 Cookie 解析身份；调用方负责管理 db 生命周期。"""
    # 登录用户优先：JWT 自带 exp/sub，不依赖服务端会话表
    token = request.cookies.get("access_token")
    if token:
        # Cookie 由客户端完全控制，坏 token 是必然输入而非意外，必须兜底成 401。
        # jwt.decode 不只解析，还做全套校验，任一失败都抛 InvalidTokenError 的子类：
        # 签名不符（密钥变更/篡改）、算法不是 HS256（如 alg=none 伪造）、
        # exp 过期（到期后浏览器里的 Cookie 仍可能残留）、缺少 require 的 exp/sub、
        # iat 在未来（服务器或客户端时钟偏差）。
        # 只捕获基类：漏掉的子类会变成 500，把异常细节暴露给攻击者。
        try:
            payload = jwt.decode(
                token,
                settings.jwt_secret,
                algorithms=["HS256"],
                options={"require": ["exp", "sub"]},
            )
        except jwt.InvalidTokenError as exc:
            raise HTTPException(401, "登录已失效") from exc
        # 以下三道 401（用户不存在/已停用/改密后旧 token）不走异常路径：
        # token 格式合法，只是账号层面已无效，与上面的签名、过期校验刻意分成两层。
        # 角色故意不写进 JWT：每次回表查，改角色/停用账号能立即生效；
        # payload["sub"]：从 token 中解析出来的用户 ID
        user = db.get(User, str(payload["sub"]))
        if user is None:
            raise HTTPException(401, "登录已失效")
        if user.status != "active":
            raise HTTPException(401, "账号已停用")
        # 改密后旧 JWT 立即作废：iat 早于 password_changed_at 即改密前签发
        issued_at = payload.get("iat")
        if (
            user.password_changed_at is not None
            and issued_at is not None
            and int(issued_at) < as_utc(user.password_changed_at).timestamp()
        ):
            raise HTTPException(401, "密码已修改，请重新登录")
        return Principal(OwnerKind.USER, user.id, user.role, user.created_at)

    # 访客身份只认 Cookie + 数据库记录；客户端无法伪造一个不存在的 id
    guest_id = request.cookies.get("guest_id")
    # 读数据库检查会话存在且未过期
    guest = db.get(GuestSession, guest_id) if guest_id else None
    if not guest or as_utc(guest.expires_at) <= datetime.now(timezone.utc):
        raise HTTPException(401, "访客会话已过期")

    return Principal(OwnerKind.GUEST, guest.id)


def current_principal(
    request: Request,
    db: Session = Depends(get_db),
) -> Principal:
    return principal_from_request(request, db)


def resolve_principal_standalone(request: Request) -> Principal:
    """短会话鉴权：SSE 长连接不能在生命周期内持有 DB session。"""
    db = SessionLocal()
    try:
        return principal_from_request(request, db)
    finally:
        db.close()


def require_role(*roles: str):
    """生成一个校验依赖：只允许指定角色访问。

    用法：Depends(require_role(Role.ADMIN, Role.SUPERADMIN))
    无身份 → 401（未登录/访客过期）；有身份但角色不够 → 403。
    """
    allowed = set(roles)

    def checker(principal: Principal = Depends(current_principal)) -> Principal:
        if principal.role not in allowed:
            raise HTTPException(403, "权限不足")
        return principal

    return checker
