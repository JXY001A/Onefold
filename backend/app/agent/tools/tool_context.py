"""工具执行上下文：身份只由 Runtime 注入，模型参数不能改写。"""

from dataclasses import dataclass, field
from datetime import date, datetime, time
from decimal import Decimal
from uuid import UUID

from ..context.citation_registry import CitationRegistry
from ..policy import AgentAccessContext


@dataclass
class ToolScope:
    owner_key: str
    conversation_id: str | None = None
    citations: CitationRegistry = field(default_factory=CitationRegistry)
    skill_ids: frozenset[str] = frozenset()
    role: str = "guest"
    run_id: str | None = None
    access: AgentAccessContext | None = None


@dataclass
class ToolContext:
    run_id: str
    query: str
    step: int
    plan: object | None = None
    scope: ToolScope | None = None


@dataclass
class ToolResult:
    text: str
    summary: str
    ok: bool
    elapsed_ms: int = 0
    error: str | None = None
    data: dict | None = None


def json_safe(value):
    """把工具结果里的日期/UUID/Decimal 转成可 JSON 序列化的值。

    SSE 与 tool_calls.audit 都走标准 json.dumps；工具层直接返回 ORM 序列化对象时
    可能夹带 datetime，统一在这里递归收口，避免执行成功却在推送阶段报错。
    """
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, dict):
        return {str(key): json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [json_safe(item) for item in value]
    return value
