"""能力层：角色只回答“是谁”，capability 回答“能做什么”。

敏感入口统一用 require_capability；普通归属校验仍走 owner_key，
避免把每个路由都包一层能力检查。
"""

from enum import Enum

from fastapi import Depends, HTTPException

from .api.core.deps import Principal, current_principal
from .roles import Role


class Capability(str, Enum):
    ADMIN_ACCESS = "admin_access"
    LAB_VIEW_OWN = "lab_view_own"
    LAB_VIEW_ALL = "lab_view_all"
    SPEC_EDIT = "spec_edit"
    SKILL_PUBLIC_MANAGE = "skill_public_manage"
    KNOWLEDGE_PUBLIC_MANAGE = "knowledge_public_manage"


# 角色 → 能力；新增能力时只改这张表，不在路由里散写角色判断
_ROLE_CAPS: dict[str, frozenset[Capability]] = {
    Role.GUEST.value: frozenset(),
    Role.MEMBER.value: frozenset({Capability.LAB_VIEW_OWN}),
    Role.ADMIN.value: frozenset({
        Capability.ADMIN_ACCESS,
        Capability.LAB_VIEW_OWN,
        Capability.SKILL_PUBLIC_MANAGE,
        Capability.KNOWLEDGE_PUBLIC_MANAGE,
    }),
    Role.SUPERADMIN.value: frozenset({
        Capability.ADMIN_ACCESS,
        Capability.LAB_VIEW_OWN,
        Capability.LAB_VIEW_ALL,
        Capability.SPEC_EDIT,
        Capability.SKILL_PUBLIC_MANAGE,
        Capability.KNOWLEDGE_PUBLIC_MANAGE,
    }),
}


def _role_value(role: str) -> str:
    return role.value if isinstance(role, Role) else str(role)


def has_capability(principal: Principal, capability: Capability) -> bool:
    return capability in _ROLE_CAPS.get(_role_value(principal.role), frozenset())


def capabilities_for_role(role: str) -> list[str]:
    """按角色返回稳定排序的 capability 列表。"""
    return sorted(cap.value for cap in _ROLE_CAPS.get(_role_value(role), frozenset()))


def capabilities_for(principal: Principal) -> list[str]:
    """给 /me 的稳定列表；前端只据此显示入口，后端仍需逐接口校验。"""
    return capabilities_for_role(principal.role)


def require_capability(capability: Capability):
    """生成 FastAPI 依赖：无身份 401，能力不足 403。"""

    def checker(principal: Principal = Depends(current_principal)) -> Principal:
        if not has_capability(principal, capability):
            raise HTTPException(403, "权限不足")
        return principal

    return checker
