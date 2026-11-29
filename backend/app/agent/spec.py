"""RunSpec：把「本轮实际生效的配置」冻结成一份可序列化快照。

预设只有三份：
    default     member / admin / superadmin
    demo        guest（限工具、关记忆）
    experiment  评测/A-B（fresh、关记忆、固定语料）

不在本模块读数据库，也不从请求里接受预设；调用方按角色解析。
"""

import hashlib
import json
from dataclasses import dataclass

from ..config import settings
from ..roles import Role
from .context import HISTORY_MAX_TURNS, SYSTEM_PROMPT

SYSTEM_PROMPT_ID = "default"
SYSTEM_PROMPT_VERSION = 1
ALL_TOOLS = ("web_search", "fetch_url")
PRESETS = frozenset({"default", "demo", "experiment"})


def _role_value(role: str) -> str:
    return role.value if isinstance(role, Role) else str(role)


@dataclass(frozen=True)
class RunSpec:
    preset: str
    model: str
    temperature: float | None
    system_prompt_id: str
    system_prompt_version: int
    system_prompt_hash: str
    tools: tuple[str, ...]
    retrieval_enabled: bool
    retrieval_top_k: int
    rerank: bool
    history_enabled: bool
    history_turns: int
    memory_enabled: bool
    budgets: dict
    max_steps: int
    tool_mode: str
    excluded: tuple[dict, ...]

    def to_dict(self) -> dict:
        return {
            "version": 1,
            "model": self.model,
            "temperature": self.temperature,
            "system_prompt_id": self.system_prompt_id,
            "system_prompt_version": self.system_prompt_version,
            "system_prompt_hash": self.system_prompt_hash,
            "tools": list(self.tools),
            "retrieval": {
                "enabled": self.retrieval_enabled,
                "top_k": self.retrieval_top_k,
                "rerank": self.rerank,
            },
            "history": {"enabled": self.history_enabled, "turns": self.history_turns},
            "memory": {"enabled": self.memory_enabled},
            "budgets": dict(self.budgets),
            "max_steps": self.max_steps,
            "tool_mode": self.tool_mode,
            "excluded": list(self.excluded),
        }

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), ensure_ascii=False, sort_keys=True)


def default_preset_for_role(role: str) -> str:
    return "demo" if _role_value(role) == Role.GUEST.value else "default"


def _prompt_hash() -> str:
    digest = hashlib.sha256(SYSTEM_PROMPT.encode("utf-8")).hexdigest()
    return f"sha256:{digest}"


def _tools_for(preset: str) -> tuple[tuple[str, ...], list[dict]]:
    """按预设和搜索开关生成工具列表，并把被剔除项写进 excluded。"""
    if not settings.search_enabled:
        return (), [{"item": name, "reason": "search_disabled"} for name in ALL_TOOLS]
    if preset == "demo":
        return ("web_search",), [{"item": "fetch_url", "reason": "guest_demo"}]
    return ALL_TOOLS, []


def resolve_run_spec(role: str, preset: str | None = None) -> RunSpec:
    """按角色解析预设；experiment 只由评测/A-B 显式传入。"""
    selected = preset or default_preset_for_role(role)
    if selected not in PRESETS:
        raise ValueError(f"unknown spec preset: {selected}")

    tools, excluded = _tools_for(selected)
    if selected == "demo":
        max_steps, memory_enabled, history_enabled = 3, False, True
    elif selected == "experiment":
        max_steps, memory_enabled, history_enabled = 10, False, False
    else:
        max_steps = settings.agent_max_steps
        memory_enabled = settings.memory_enabled
        history_enabled = True

    return RunSpec(
        preset=selected,
        model=settings.model,
        temperature=None,
        system_prompt_id=SYSTEM_PROMPT_ID,
        system_prompt_version=SYSTEM_PROMPT_VERSION,
        system_prompt_hash=_prompt_hash(),
        tools=tools,
        retrieval_enabled=settings.rag_enabled,
        retrieval_top_k=settings.rag_top_k,
        rerank=settings.rerank_enabled,
        history_enabled=history_enabled,
        history_turns=HISTORY_MAX_TURNS,
        memory_enabled=memory_enabled,
        budgets={
            "history": settings.context_history,
            "rag": settings.context_rag,
            "memory": settings.context_memory,
            "tool_result": settings.context_tool_result,
            "full_runs": settings.context_full_runs,
        },
        max_steps=max_steps,
        tool_mode="live",
        excluded=tuple(excluded),
    )
