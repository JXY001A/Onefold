"""Agent 统一身份与权限策略：身份只由服务端注入，工具与检索共用同一套判定。"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from ..capabilities import Capability, capabilities_for_role
from ..config import settings
from ..roles import Role


class DataScope(str, Enum):
    PERSONAL = "personal"
    PUBLIC = "public"
    TEMP = "temp"


class Action(str, Enum):
    KNOWLEDGE_SEARCH = "knowledge.search"
    KNOWLEDGE_READ = "knowledge.read"
    KNOWLEDGE_MANAGE_PERSONAL = "knowledge.manage_personal"
    KNOWLEDGE_MANAGE_PUBLIC = "knowledge.manage_public"


@dataclass(frozen=True)
class ResourceRef:
    scope: DataScope
    kind: str = "resource"
    resource_id: str = ""
    owner_key: str | None = None
    conversation_id: str | None = None


@dataclass(frozen=True)
class Decision:
    allowed: bool
    reason: str = ""


@dataclass(frozen=True)
class AgentAccessContext:
    owner_key: str
    role: str
    capabilities: frozenset[str]
    is_guest: bool
    conversation_id: str | None = None
    run_id: str | None = None

    @property
    def can_read_public(self) -> bool:
        return bool(settings.public_kb_guest_read or not self.is_guest)

    @property
    def read_scopes(self) -> frozenset[DataScope]:
        scopes: set[DataScope] = {DataScope.TEMP}
        if self.owner_key:
            scopes.add(DataScope.PERSONAL)
        if self.can_read_public:
            scopes.add(DataScope.PUBLIC)
        return frozenset(scopes)

    def has_capability(self, capability: Capability | str) -> bool:
        value = capability.value if isinstance(capability, Capability) else str(capability)
        if value in self.capabilities:
            return True
        if value == Capability.ADMIN_ACCESS.value:
            return self.role in (Role.ADMIN.value, Role.SUPERADMIN.value)
        return False


def build_access_context(
    owner_key: str,
    role: str = Role.MEMBER.value,
    *,
    conversation_id: str | None = None,
    run_id: str | None = None,
) -> AgentAccessContext:
    role_value = role.value if isinstance(role, Role) else str(role or Role.MEMBER.value)
    is_guest = bool(owner_key.startswith("guest:") or (not owner_key and role_value == Role.GUEST.value))
    return AgentAccessContext(
        owner_key=owner_key,
        role=role_value,
        capabilities=frozenset(capabilities_for_role(role_value)),
        is_guest=is_guest,
        conversation_id=conversation_id,
        run_id=run_id,
    )


def access_from_scope(scope) -> AgentAccessContext:
    """兼容已有 ToolScope 测试：没有显式 access 时按 scope 字段构造。"""
    if scope is None:
        return build_access_context("", Role.GUEST.value)
    access = getattr(scope, "access", None)
    if access is not None:
        return access
    return build_access_context(
        getattr(scope, "owner_key", "") or "",
        getattr(scope, "role", Role.MEMBER.value) or Role.MEMBER.value,
        conversation_id=getattr(scope, "conversation_id", None),
        run_id=getattr(scope, "run_id", None),
    )


def authorize(access: AgentAccessContext, action: Action, resource: ResourceRef) -> Decision:
    """按资源范围 + 动作做统一判定；默认拒绝。"""
    if resource.scope == DataScope.PUBLIC:
        if action in (Action.KNOWLEDGE_READ, Action.KNOWLEDGE_SEARCH):
            if access.can_read_public:
                return Decision(True)
            return Decision(False, "当前身份不能读取公共知识库")
        if action == Action.KNOWLEDGE_MANAGE_PUBLIC:
            if access.has_capability(Capability.KNOWLEDGE_PUBLIC_MANAGE):
                return Decision(True)
            return Decision(False, "公共知识库管理仅允许管理员操作")
        return Decision(False, "公共知识页为只读快照，不能通过个人接口修改")

    if resource.scope == DataScope.PERSONAL:
        if action == Action.KNOWLEDGE_MANAGE_PUBLIC:
            if access.has_capability(Capability.KNOWLEDGE_PUBLIC_MANAGE):
                return Decision(True)
            return Decision(False, "公共知识库发布仅允许管理员操作")
        if resource.owner_key and resource.owner_key != access.owner_key:
            return Decision(False, "无权访问他人个人知识资源")
        if action in (Action.KNOWLEDGE_READ, Action.KNOWLEDGE_SEARCH):
            return Decision(True)
        if action in (Action.KNOWLEDGE_MANAGE_PERSONAL,):
            if access.is_guest:
                return Decision(False, "游客不能使用个人知识库管理能力")
            return Decision(True)
        return Decision(False, "不支持的个人知识资源操作")

    if resource.scope == DataScope.TEMP:
        if resource.owner_key and resource.owner_key != access.owner_key:
            return Decision(False, "无权访问他人临时文档")
        if resource.conversation_id and resource.conversation_id != access.conversation_id:
            return Decision(False, "无权访问其他会话的临时文档")
        return Decision(True)

    return Decision(False, "未知资源范围")


def ensure_public_manage(access: AgentAccessContext) -> None:
    decision = authorize(
        access,
        Action.KNOWLEDGE_MANAGE_PUBLIC,
        ResourceRef(scope=DataScope.PUBLIC),
    )
    if not decision.allowed:
        raise PermissionError(decision.reason or "权限不足")


def ensure_personal_manage(access: AgentAccessContext, owner_key: str | None = None) -> str:
    if not access.owner_key:
        raise PermissionError("知识库工具需要登录身份")
    decision = authorize(
        access,
        Action.KNOWLEDGE_MANAGE_PERSONAL,
        ResourceRef(scope=DataScope.PERSONAL, owner_key=owner_key or access.owner_key),
    )
    if not decision.allowed:
        raise PermissionError(decision.reason or "权限不足")
    return access.owner_key
