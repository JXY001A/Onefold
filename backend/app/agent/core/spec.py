"""RunSpec：把「本轮实际生效的配置」冻结成一份可序列化快照。

预设只有三份：
    default     member / admin / superadmin
    demo        guest（限外部工具、开记忆）
    experiment  评测/A-B（fresh、关记忆、固定语料）

不在本模块读数据库，也不从请求里接受预设；调用方按角色解析。
"""

import hashlib
import json
from dataclasses import dataclass
from enum import Enum

from app.config import settings
from app.roles import Role
from ..context.context import HISTORY_MAX_TURNS, SYSTEM_PROMPT
from ..tools.history_tool import HISTORY_TOOL
from ..tools.knowledge_tool import KNOWLEDGE_TOOL
from ..tools.memory_tool import MEMORY_TOOL
from .plan import TODO_TOOL


class SpecPreset(str, Enum):
    """预设名的唯一事实来源（runs.spec_preset 存的就是这些字符串）。

    业务代码禁止再写裸的 "default" / "demo" / "experiment"，一律引用本枚举，
    避免新增或改名预设时漏改判断分支。与 roles.py 同款 str 混入：与库中
    已存字符串逐一相等；但 str(member) 会得到 "SpecPreset.DEMO"，
    序列化、拼接、落库一律用 .value，保持纯字符串。
    """

    DEFAULT = "default"
    DEMO = "demo"
    EXPERIMENT = "experiment"


SYSTEM_PROMPT_ID = "default"
SYSTEM_PROMPT_VERSION = 27
WEB_SEARCH_TOOL = "web_search"
FETCH_URL_TOOL = "fetch_url"
# 仅外部联网工具；知识库/历史/记忆/计划是内部能力，由 internal_tools 派生
EXTERNAL_TOOLS = (WEB_SEARCH_TOOL, FETCH_URL_TOOL)
# 白名单从枚举派生，避免枚举与常量集合两处维护、改一处漏一处
PRESETS = frozenset(preset.value for preset in SpecPreset)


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
    # 仅外部联网工具；内部工具由 internal_tools 按 flags 派生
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

    @property
    def internal_tools(self) -> tuple[str, ...]:
        """本轮生效的内部工具；顺序与 specs_for 挂载顺序一致。"""
        names: list[str] = []
        if self.retrieval_enabled:
            names.append(KNOWLEDGE_TOOL)
        if self.history_enabled:
            names.append(HISTORY_TOOL)
        if self.memory_enabled:
            names.append(MEMORY_TOOL)
        names.append(TODO_TOOL)
        return tuple(names)

    @property
    def tool_flags(self) -> tuple[bool, bool, bool]:
        """供 specs_for 使用：(history, memory, knowledge)。"""
        return (self.history_enabled, self.memory_enabled, self.retrieval_enabled)

    def to_dict(self) -> dict:
        return {
            "version": 1,
            "model": self.model,
            "temperature": self.temperature,
            "system_prompt_id": self.system_prompt_id,
            "system_prompt_version": self.system_prompt_version,
            "system_prompt_hash": self.system_prompt_hash,
            "tools": list(self.tools),
            "internal_tools": list(self.internal_tools),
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
    # 返回 .value 而非枚举成员：RunSpec.preset 要落库，保持纯 str 最稳
    if _role_value(role) == Role.GUEST.value:
        return SpecPreset.DEMO.value
    return SpecPreset.DEFAULT.value


def _prompt_hash() -> str:
    digest = hashlib.sha256(SYSTEM_PROMPT.encode("utf-8")).hexdigest()
    return f"sha256:{digest}"


def _tools_for(preset: str) -> tuple[tuple[str, ...], list[dict]]:
    """按预设和搜索开关生成工具列表，并把被剔除项写进 excluded。"""
    if not settings.search_enabled:
        return (), [{"item": name, "reason": "search_disabled"} for name in EXTERNAL_TOOLS]
    if preset == SpecPreset.DEMO:
        return (WEB_SEARCH_TOOL,), [{"item": FETCH_URL_TOOL, "reason": "guest_demo"}]
    return EXTERNAL_TOOLS, []


def resolve_run_spec(role: str, preset: str | None = None) -> RunSpec:
    """按角色解析预设；experiment 只由评测/A-B 显式传入。"""
    selected = preset or default_preset_for_role(role)
    if selected not in PRESETS:
        raise ValueError(f"unknown spec preset: {selected}")

    tools, excluded = _tools_for(selected)
    if selected == SpecPreset.DEMO:
        # 游客任务也要能完成多步检索与图表生成，步数上限与成员接近但仍保留演示限制
        max_steps, memory_enabled, history_enabled = 20, True, True
    elif selected == SpecPreset.EXPERIMENT:
        max_steps, memory_enabled, history_enabled = 10, False, False
    else:
        max_steps = settings.agent_max_steps
        memory_enabled = settings.memory_enabled
        history_enabled = True

    return RunSpec(
        preset=selected,
        model=settings.model,
        temperature=settings.model_temperature,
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
