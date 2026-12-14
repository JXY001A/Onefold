"""工具执行上下文：身份只由 Runtime 注入，模型参数不能改写。"""

from dataclasses import dataclass, field

from ..context.citation_registry import CitationRegistry


@dataclass(frozen=True)
class ToolScope:
    owner_key: str
    conversation_id: str | None = None
    citations: CitationRegistry = field(default_factory=CitationRegistry)
    skill_ids: frozenset[str] = frozenset()
    role: str = "guest"
    run_id: str | None = None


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
