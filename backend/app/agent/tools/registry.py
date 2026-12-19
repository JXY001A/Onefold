"""工具注册表：声明给模型的 tools，并负责执行与审计。

只放「进程内、需要用户上下文」的工具声明与分发；不可信代码走 sandbox-runner。
新增工具时只登记一条 ToolDescriptor：schema、执行器、超时、审计参数与展示元数据
都在这条记录里，上下文快照仍按通用 tool 消息处理，不感知具体工具。"""

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from typing import Awaitable, Callable

from app.capabilities import Capability
from app.config import settings
from app.services import tools as web
from app.services.infra.tool_audit import save_tool_call
from .tool_context import ToolContext, ToolResult, ToolScope, json_safe
from .todo_tool import TODO_SPEC
from .chart_tool import (
    RENDER_CHART,
    RENDER_CHART_SPEC,
    chart_audit_args,
    chart_target,
    run_render_chart,
)
from .attachment_tool import (
    ANALYZE_IMAGE,
    ANALYZE_IMAGE_SPEC,
    READ_ATTACHMENT,
    READ_ATTACHMENT_SPEC,
    run_analyze_image,
    run_read_attachment,
)
from .filesystem_tool import (
    LIST_FILES,
    LIST_SPEC,
    READ_FILE,
    READ_SPEC,
    WRITE_FILE,
    WRITE_SPEC,
    run_list_files,
    run_read_file,
    run_write_file,
)
from .history_tool import HISTORY_SPEC, HISTORY_TOOL, run_read_history
from .knowledge_tool import KNOWLEDGE_SPEC, KNOWLEDGE_TOOL, run_search_knowledge
from .knowledge_page_tool import (
    LIST_KNOWLEDGE_PAGES,
    READ_KNOWLEDGE_PAGE,
    SAVE_KNOWLEDGE_PAGE_DRAFT,
    SPECS as KNOWLEDGE_PAGE_SPECS,
    UPDATE_KNOWLEDGE_PAGE_META,
    run_list_knowledge_pages,
    run_read_knowledge_page,
    run_save_knowledge_page_draft,
    run_update_knowledge_page_meta,
)
from .knowledge_taxonomy_tool import (
    MANAGE_KNOWLEDGE_TAXONOMY,
    SPECS as KNOWLEDGE_TAXONOMY_SPECS,
    run_manage_knowledge_taxonomy,
)
from .knowledge_public_tool import (
    LIST_PUBLIC_KNOWLEDGE_PAGES,
    MANAGE_PUBLIC_KNOWLEDGE_TAXONOMY,
    PUBLISH_PUBLIC_KNOWLEDGE_PAGE,
    READ_PUBLIC_KNOWLEDGE_PAGE,
    SPECS as KNOWLEDGE_PUBLIC_SPECS,
    UNPUBLISH_PUBLIC_KNOWLEDGE_PAGE,
    UPDATE_PUBLIC_KNOWLEDGE_PAGE_META,
    run_list_public_knowledge_pages,
    run_manage_public_knowledge_taxonomy,
    run_publish_public_knowledge_page,
    run_read_public_knowledge_page,
    run_unpublish_public_knowledge_page,
    run_update_public_knowledge_page_meta,
)
from ..policy import AgentAccessContext, access_from_scope
from .memory_tool import MEMORY_SPEC, MEMORY_TOOL, run_search_memory
from .skill_install_tool import (
    INSTALL_SKILL,
    INSTALL_SPEC,
    run_install_github_skill,
)
from .sandbox_tool import (
    RUN_CODE,
    RUN_CODE_SPEC,
    RUN_SKILL_SCRIPT,
    RUN_SKILL_SPEC,
    run_code,
    run_skill_script,
)

log = logging.getLogger("onefold.tools")

_WEB_SPECS = [
    {
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "联网搜索实时信息。适合新闻、天气、价格、赛事、新版本发布及近期事件，以及你不确定或可能过时的事实。"
            "返回标题、来源、时间与摘要。中文查询效果最好；支持 site:github.com、lang:zh 等语法。",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "搜索词，1~128 字"},
                    "count": {
                        "type": "integer",
                        "description": "返回条数，1~50，默认 5",
                        "minimum": 1,
                        "maximum": 50,
                    },
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fetch_url",
            "description": "抓取指定网页的正文（Markdown）。用户给出链接，或搜索摘要不足以回答、需要全文时使用。只支持公网 http/https。",
            "parameters": {
                "type": "object",
                "properties": {"url": {"type": "string", "description": "要抓取的网页地址"}},
                "required": ["url"],
            },
        },
    },
]


async def _run_web_search(args: dict, ctx: ToolContext):
    text, count, data = await web.search(
        str(args.get("query") or ""), args.get("count"), ctx.query
    )
    summary = f"找到 {count} 条结果" if count else "没有找到结果"
    return text, summary, True, None, data


async def _run_fetch_url(args: dict, ctx: ToolContext):
    text, size, data = await web.fetch(str(args.get("url") or ""))
    summary = f"读取 {size} 字" if size else "没有可读正文"
    return text, summary, True, None, data


async def _run_todo(args: dict, ctx: ToolContext):
    if ctx.plan is None:
        raise ValueError("todo_write 未初始化计划状态")
    ok, text, plan = ctx.plan.update(args)
    data = {"kind": "plan", "plan": plan} if plan else None
    return text, text[:120], ok, None if ok else text, data


def _scope_runner(fn_name: str):
    async def run(args: dict, ctx: ToolContext):
        fn = globals()[fn_name]
        return await fn(args, ctx.scope)

    return run


def _target_from(*keys: str):
    def extract(args: dict, data: dict | None) -> str:
        for source in (data or {}, args or {}):
            for key in keys:
                value = source.get(key)
                if value not in (None, ""):
                    return str(value)[:500]
        return ""

    return extract


def _target_history(args: dict, _data: dict | None) -> str:
    query = str(args.get("query") or "").strip()
    if query:
        return query[:500]
    start, end = args.get("from_turn"), args.get("to_turn")
    if start in (None, "") and end in (None, ""):
        return ""
    return f"第 {start or '?'}-{end or '?'} 轮"


def _target_code(args: dict, _data: dict | None) -> str:
    language = str(args.get("language") or "").strip()
    return f"{language} 代码" if language else "代码"


def _target_skill(args: dict, data: dict | None) -> str:
    script = str(args.get("script") or "").strip()
    if script:
        return script[:500]
    return str((data or {}).get("name") or args.get("url") or "")[:500]


def _target_install(args: dict, data: dict | None) -> str:
    data = data or {}
    return str(data.get("name") or args.get("url") or "")[:500]


def _target_todo(args: dict, _data: dict | None) -> str:
    return str(args.get("goal") or "")[:500]


def _sandbox_audit_args(raw_args: str, args: dict) -> str:
    keep = {
        key: value
        for key, value in args.items()
        if key in ("language", "skill_id", "script", "timeout_s")
    }
    if "code" in args:
        keep["code_chars"] = len(str(args.get("code") or ""))
    return json.dumps(keep, ensure_ascii=False)


@dataclass(frozen=True)
class ToolDescriptor:
    name: str
    spec: dict
    runner: Callable[[dict, ToolContext], Awaitable[tuple]]
    label: str
    kind: str
    group: str = "always"
    target: Callable[[dict, dict | None], str] | None = None
    timeout_setting: str = "agent_tool_timeout_s"
    audit_args: Callable[[str, dict], str] | None = None
    # 需要的能力（capabilities.py）；无权限时既不下发给模型，也会在执行层拒绝
    required_capability: str | None = None

    def display(self, args: dict, data: dict | None) -> dict:
        target = ""
        if self.target is not None:
            try:
                target = self.target(args, data)
            except Exception:  # noqa: BLE001 - 展示信息不能影响工具执行
                target = ""
        return {"label": self.label, "kind": self.kind, "target": target}


TOOL_DESCRIPTORS: tuple[ToolDescriptor, ...] = (
    ToolDescriptor(
        name="web_search", spec=_WEB_SPECS[0], runner=_run_web_search,
        label="联网搜索", kind="web_search", group="web",
        target=_target_from("query"),
    ),
    ToolDescriptor(
        name="fetch_url", spec=_WEB_SPECS[1], runner=_run_fetch_url,
        label="读取网页", kind="web_fetch", group="web",
        target=_target_from("url"),
    ),
    ToolDescriptor(
        name=KNOWLEDGE_TOOL, spec=KNOWLEDGE_SPEC, runner=_scope_runner("run_search_knowledge"),
        label="检索知识库", kind="knowledge_search", group="knowledge",
        target=_target_from("query"),
    ),
    ToolDescriptor(
        name=LIST_KNOWLEDGE_PAGES, spec=KNOWLEDGE_PAGE_SPECS[0],
        runner=_scope_runner("run_list_knowledge_pages"),
        label="列出知识页", kind="knowledge_page_search", group="knowledge_pages",
        target=_target_from("query", "category_id", "tag"),
    ),
    ToolDescriptor(
        name=READ_KNOWLEDGE_PAGE, spec=KNOWLEDGE_PAGE_SPECS[1],
        runner=_scope_runner("run_read_knowledge_page"),
        label="读取知识页", kind="knowledge_page_read", group="knowledge_pages",
        target=_target_from("page_id", "title"),
    ),
    ToolDescriptor(
        name=SAVE_KNOWLEDGE_PAGE_DRAFT, spec=KNOWLEDGE_PAGE_SPECS[2],
        runner=_scope_runner("run_save_knowledge_page_draft"),
        label="保存知识页草稿", kind="knowledge_page_draft", group="knowledge_pages",
        target=_target_from("title", "page_id"),
    ),
    ToolDescriptor(
        name=UPDATE_KNOWLEDGE_PAGE_META, spec=KNOWLEDGE_PAGE_SPECS[3],
        runner=_scope_runner("run_update_knowledge_page_meta"),
        label="更新知识页信息", kind="knowledge_page_meta_updated", group="knowledge_pages",
        target=_target_from("page_id", "title"),
    ),
    ToolDescriptor(
        name=MANAGE_KNOWLEDGE_TAXONOMY, spec=KNOWLEDGE_TAXONOMY_SPECS[0],
        runner=_scope_runner("run_manage_knowledge_taxonomy"),
        label="管理知识库结构", kind="knowledge_taxonomy", group="knowledge_pages",
        target=_target_from("action", "name", "category_id", "page_id"),
    ),
    ToolDescriptor(
        name=LIST_PUBLIC_KNOWLEDGE_PAGES, spec=KNOWLEDGE_PUBLIC_SPECS[0],
        runner=_scope_runner("run_list_public_knowledge_pages"),
        label="列出公共知识页", kind="public_knowledge_page_search", group="knowledge_public",
        target=_target_from("query"), required_capability=Capability.KNOWLEDGE_PUBLIC_MANAGE.value,
    ),
    ToolDescriptor(
        name=READ_PUBLIC_KNOWLEDGE_PAGE, spec=KNOWLEDGE_PUBLIC_SPECS[1],
        runner=_scope_runner("run_read_public_knowledge_page"),
        label="读取公共知识页", kind="public_knowledge_page_read", group="knowledge_public",
        target=_target_from("page_id"), required_capability=Capability.KNOWLEDGE_PUBLIC_MANAGE.value,
    ),
    ToolDescriptor(
        name=PUBLISH_PUBLIC_KNOWLEDGE_PAGE, spec=KNOWLEDGE_PUBLIC_SPECS[2],
        runner=_scope_runner("run_publish_public_knowledge_page"),
        label="发布公共知识页", kind="public_knowledge_page_publish", group="knowledge_public",
        target=_target_from("source_page_id"), required_capability=Capability.KNOWLEDGE_PUBLIC_MANAGE.value,
    ),
    ToolDescriptor(
        name=UNPUBLISH_PUBLIC_KNOWLEDGE_PAGE, spec=KNOWLEDGE_PUBLIC_SPECS[3],
        runner=_scope_runner("run_unpublish_public_knowledge_page"),
        label="下架公共知识页", kind="public_knowledge_page_unpublish", group="knowledge_public",
        target=_target_from("public_page_id"), required_capability=Capability.KNOWLEDGE_PUBLIC_MANAGE.value,
    ),
    ToolDescriptor(
        name=UPDATE_PUBLIC_KNOWLEDGE_PAGE_META, spec=KNOWLEDGE_PUBLIC_SPECS[4],
        runner=_scope_runner("run_update_public_knowledge_page_meta"),
        label="更新公共知识页信息", kind="public_knowledge_page_meta", group="knowledge_public",
        target=_target_from("public_page_id"), required_capability=Capability.KNOWLEDGE_PUBLIC_MANAGE.value,
    ),
    ToolDescriptor(
        name=MANAGE_PUBLIC_KNOWLEDGE_TAXONOMY, spec=KNOWLEDGE_PUBLIC_SPECS[5],
        runner=_scope_runner("run_manage_public_knowledge_taxonomy"),
        label="管理公共知识库结构", kind="public_knowledge_taxonomy", group="knowledge_public",
        target=_target_from("action", "name", "category_id"), required_capability=Capability.KNOWLEDGE_PUBLIC_MANAGE.value,
    ),
    ToolDescriptor(
        name=HISTORY_TOOL, spec=HISTORY_SPEC, runner=_scope_runner("run_read_history"),
        label="回查历史", kind="history", group="history",
        target=_target_history,
    ),
    ToolDescriptor(
        name=MEMORY_TOOL, spec=MEMORY_SPEC, runner=_scope_runner("run_search_memory"),
        label="检索记忆", kind="memory_search", group="memory",
        target=_target_from("query"),
    ),
    ToolDescriptor(
        name=READ_FILE, spec=READ_SPEC, runner=_scope_runner("run_read_file"),
        label="读取文件", kind="file_read", group="files",
        target=_target_from("path"),
    ),
    ToolDescriptor(
        name=LIST_FILES, spec=LIST_SPEC, runner=_scope_runner("run_list_files"),
        label="列出目录", kind="file_list", group="files",
        target=_target_from("path"),
    ),
    ToolDescriptor(
        name=WRITE_FILE, spec=WRITE_SPEC, runner=_scope_runner("run_write_file"),
        label="写入文件", kind="file_write", group="write",
        target=_target_from("path"),
    ),
    ToolDescriptor(
        name=READ_ATTACHMENT, spec=READ_ATTACHMENT_SPEC,
        runner=_scope_runner("run_read_attachment"),
        label="读取附件", kind="attachment_read", group="attachments",
        target=_target_from("attachment_id", "path"),
    ),
    ToolDescriptor(
        name=ANALYZE_IMAGE, spec=ANALYZE_IMAGE_SPEC,
        runner=_scope_runner("run_analyze_image"),
        label="分析图片", kind="image_analyze", group="attachments",
        target=_target_from("attachment_id", "path"),
        timeout_setting="attachment_tool_timeout_s",
    ),
    ToolDescriptor(
        name=RUN_CODE, spec=RUN_CODE_SPEC, runner=_scope_runner("run_code"),
        label="执行代码", kind="code", group="code",
        target=_target_code, audit_args=_sandbox_audit_args,
    ),
    ToolDescriptor(
        name=RUN_SKILL_SCRIPT, spec=RUN_SKILL_SPEC, runner=_scope_runner("run_skill_script"),
        label="执行技能脚本", kind="skill_script", group="guest_skill",
        target=_target_skill, audit_args=_sandbox_audit_args,
    ),
    ToolDescriptor(
        name=INSTALL_SKILL, spec=INSTALL_SPEC, runner=_scope_runner("run_install_github_skill"),
        label="安装 Skill", kind="skill_install", group="always",
        target=_target_install, timeout_setting="skill_install_timeout_s",
    ),
    ToolDescriptor(
        name="todo_write", spec=TODO_SPEC, runner=_run_todo,
        label="更新计划", kind="plan", group="always",
        target=_target_todo,
    ),
    ToolDescriptor(
        name=RENDER_CHART, spec=RENDER_CHART_SPEC, runner=run_render_chart,
        label="生成图表", kind="chart", group="always",
        target=chart_target, audit_args=chart_audit_args,
    ),
)
TOOL_BY_NAME: dict[str, ToolDescriptor] = {item.name: item for item in TOOL_DESCRIPTORS}


def available() -> list[dict]:
    """当前可用工具的 schema；关闭开关时返回空列表（行为与未接入一致）。"""
    if not settings.search_enabled:
        return []
    return [item.spec for item in TOOL_DESCRIPTORS if item.group == "web"]


def specs_for(
    names: tuple[str, ...] | list[str],
    history: bool = False,
    memory: bool = False,
    knowledge: bool = False,
    *,
    files: bool = True,
    guest: bool = False,
    access: AgentAccessContext | None = None,
) -> list[dict]:
    """按 RunSpec + 访问上下文过滤工具；能力不足的管理员工具不会下发给模型。"""
    wanted = set(names)
    specs: list[dict] = []
    effective_guest = access.is_guest if access is not None else guest
    capabilities = access.capabilities if access is not None else frozenset()
    for item in TOOL_DESCRIPTORS:
        if item.required_capability and item.required_capability not in capabilities:
            continue
        include = False
        if item.group == "web":
            include = settings.search_enabled and item.name in wanted
        elif item.group == "knowledge":
            include = knowledge
        elif item.group == "history":
            include = history
        elif item.group == "memory":
            include = memory
        elif item.group == "files":
            include = files
        elif item.group == "write":
            include = files and not effective_guest
        elif item.group == "knowledge_pages":
            include = not effective_guest
        elif item.group == "knowledge_public":
            include = not effective_guest and bool(item.required_capability)
        elif item.group == "attachments":
            include = files and not effective_guest
        elif item.group == "code":
            include = not effective_guest
        elif item.group == "guest_skill":
            include = effective_guest
        else:
            include = True
        if include:
            specs.append(item.spec)
    return specs


async def execute(name: str, raw_args: str, ctx: ToolContext, call_id: str) -> ToolResult:
    """执行一次工具调用。**永不抛异常**：失败也要转成给模型看的文本。"""
    started = time.monotonic()
    descriptor = TOOL_BY_NAME.get(name)
    text, summary, ok, error, data = "", "", True, None, None
    args: dict = {}

    try:
        args = json.loads(raw_args or "{}")
        if not isinstance(args, dict):
            raise ValueError("参数必须是 JSON 对象")
        if descriptor is None:
            raise ValueError(f"未知工具 {name}")
        if descriptor.required_capability:
            access = access_from_scope(ctx.scope)
            if not access.has_capability(descriptor.required_capability):
                raise PermissionError("权限不足")
        # 超出指定时间会取消请求
        timeout_s = getattr(settings, descriptor.timeout_setting)
        async with asyncio.timeout(timeout_s):
            text, summary, ok, error, data = await descriptor.runner(args, ctx)
    except TimeoutError:
        ok, error = False, "执行超时"
        text = f"{name} 执行超时，请基于已有信息作答，或告知用户稍后再试。"
        summary = error
    except Exception as exc:  # noqa: BLE001 - 工具失败不能让整轮对话崩掉
        ok = False
        error = str(exc) or type(exc).__name__
        text = f"{name} 执行失败：{error}。可以换个方式再试，或直接告知用户。"
        summary = error

    base = json_safe(dict(data)) if isinstance(data, dict) else {}
    display = (
        descriptor.display(args, base)
        if descriptor is not None
        else {"label": name, "kind": "generic", "target": ""}
    )
    base["display"] = display
    if isinstance(base.get("files"), list):
        for entry in base["files"]:
            if isinstance(entry, dict):
                entry.setdefault("tool_call_id", call_id)
                entry.setdefault("tool_name", name)
    data = base

    elapsed = int((time.monotonic() - started) * 1000)
    audit_args = raw_args or ""
    if descriptor is not None and descriptor.audit_args is not None and isinstance(args, dict):
        audit_args = descriptor.audit_args(raw_args or "", args)
    try:
        save_tool_call(
            run_id=ctx.run_id, tool_name=name, args=audit_args, summary=summary, data=data,
            status="ok" if ok else "error", elapsed_ms=elapsed, llm_call_id=call_id,
            step=ctx.step, error=error,
        )
    except Exception:  # 审计写失败不影响对话
        log.warning("写 tool_calls 失败", exc_info=True)

    return ToolResult(text=text, summary=summary, ok=ok, elapsed_ms=elapsed, error=error, data=data)
