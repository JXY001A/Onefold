"""代码执行工具：调用内部 sandbox-runner，不在 API 进程执行。"""

from __future__ import annotations

from pathlib import PurePosixPath
import asyncio
from typing import Protocol

from app.config import settings
from app.db import SessionLocal
from app.roles import GUEST_OWNER_PREFIX
from app.services.artifacts.store import register_artifacts
from app.services.files.refs import artifact_file_ref, build_file_ref
from app.services.sandbox import client, quota, workspace
from app.services.skills import get_visible_enabled

RUN_CODE = "run_code"
RUN_SKILL_SCRIPT = "run_skill_script"
SCRIPT_SUFFIXES = {".py", ".sh", ".js", ".mjs", ".cjs"}


class SandboxScope(Protocol):
    owner_key: str
    conversation_id: str | None
    skill_ids: frozenset[str]
    run_id: str | None


RUN_CODE_SPEC = {
    "type": "function",
    "function": {
        "name": RUN_CODE,
        "description": "在隔离沙箱中执行 Python、bash 或 Node 代码，工作目录为 /workspace；也可通过代码调用当前会话已选 /skills 下的脚本。无网络、非 root、资源受限。同一镜像内置 bash、Python 3.12 与 Node.js 20（bash / Python 中也可直接调用 node）；Python 预装 numpy、pandas、Pillow、pypdf/pdfplumber、python-docx、openpyxl、python-pptx、beautifulsoup4/lxml、markdown、jinja2、pyyaml、tabulate，系统含 poppler-utils（pdftotext/pdftoppm）。调用时 language 只填 python/bash/node（省略默认 python），代码完整放在 code；不要把代码写进 language。",
        "parameters": {
            "type": "object",
            "properties": {
                "language": {
                    "type": "string",
                    "enum": ["python", "bash", "node"],
                    "description": "运行语言，只能是 python/bash/node；省略时默认 python",
                },
                "code": {"type": "string", "description": "要执行的完整代码，最大 100KB；不要省略"},
            },
            "required": ["code"],
        },
    },
}

RUN_SKILL_SPEC = {
    "type": "function",
    "function": {
        "name": RUN_SKILL_SCRIPT,
        "description": "执行当前会话已选 Skill 的 scripts/ 下脚本（.py/.sh/.js/.mjs/.cjs），在隔离沙箱中运行；同一镜像内置 bash、Python 3.12 与 Node.js 20，Python 环境预装常用离线文档/图片处理库，无网络。",
        "parameters": {
            "type": "object",
            "properties": {
                "skill_id": {"type": "string", "description": "Skill ID"},
                "script": {"type": "string", "description": "相对路径，如 scripts/main.py"},
                "args": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "传给脚本的参数，最多 20 个",
                },
            },
            "required": ["skill_id", "script"],
        },
    },
}


def _scope(scope: SandboxScope | None) -> SandboxScope | None:
    return scope if scope and scope.owner_key and scope.conversation_id else None


def _render(result: dict) -> tuple[str, str, bool, str | None, dict]:
    status = "超时" if result.get("timed_out") else f"exit {result.get('exit_code')}"
    text = f"[{status} · {result.get('duration_ms', 0)}ms]"
    if result.get("truncated"):
        text += "（输出已截断）"
    stdout = (result.get("stdout") or "").rstrip()
    stderr = (result.get("stderr") or "").rstrip()
    if stdout:
        text += f"\nstdout:\n{stdout}"
    if stderr:
        text += f"\nstderr:\n{stderr}"
    if not stdout and not stderr:
        text += "\n（无输出）"
    ok = bool(result.get("ok"))
    error = None if ok else (stderr[:200] or status)
    return text, status, ok, error, result


async def _with_artifacts(result: dict, scope: SandboxScope) -> dict:
    items = result.get("artifacts") or []
    if not items or not getattr(scope, "run_id", None):
        return result
    try:
        registered = await asyncio.to_thread(
            register_artifacts,
            owner_key=scope.owner_key,
            conversation_id=scope.conversation_id,
            run_id=scope.run_id,
            items=items,
        )
        result["artifacts"] = registered
        result["files"] = list(result.get("files") or []) + [
            artifact_file_ref(item) for item in registered
        ]
    except Exception:
        result["artifacts"] = []
    return result


async def _snapshot_files(scope: SandboxScope) -> dict[str, tuple[int, int]]:
    if scope.owner_key.startswith(GUEST_OWNER_PREFIX) or not scope.conversation_id:
        return {}
    try:
        # 获取文件快照
        return await asyncio.to_thread(
            workspace.snapshot_files, scope.owner_key, scope.conversation_id
        )
    except Exception:
        return {}


def _workspace_file_refs(
    scope: SandboxScope,
    before: dict[str, tuple[int, int]],
    after: dict[str, tuple[int, int]],
    tool_name: str,
) -> list[dict]:
    if not scope.conversation_id:
        return []
    out: list[dict] = []
    for virtual, meta in sorted(after.items()):
        previous = before.get(virtual)
        if previous == meta:
            continue
        out.append(
            build_file_ref(
                scope.conversation_id,
                virtual,
                meta[1],
                op="created" if previous is None else "modified",
                tool_name=tool_name,
            )
        )
        if len(out) >= 20:
            break
    return out


async def run_code(args: dict, scope: SandboxScope | None):
    scope = _scope(scope)
    if scope is None:
        return "缺少会话身份，无法执行代码。", "缺少身份", False, "sandbox_scope_missing", None
    if scope.owner_key.startswith(GUEST_OWNER_PREFIX):
        return "游客不能执行通用代码，只能运行选中的公共 Skill 脚本。", "游客无执行权限", False, "guest_code_denied", None
    raw_language = str(args.get("language") or "").strip()
    code = str(args.get("code") or "")
    language = raw_language.lower()
    # 兼容模型常见参数偏差：省略 language 默认 python，接受 python3/sh/js 等别名
    aliases = {
        "python3": "python", "py": "python",
        "sh": "bash", "shell": "bash",
        "js": "node", "javascript": "node", "nodejs": "node",
    }
    language = aliases.get(language, language)

    def guess_language(source: str) -> str:
        """根据常见起始形态粗略判断语言，仅在模型参数畸形时兜底。"""
        probe = source.lstrip()
        if probe.startswith("#!"):
            first = probe.splitlines()[0].lower()
            if "python" in first:
                return "python"
            if any(key in first for key in ("bash", "sh", "zsh")):
                return "bash"
            if "node" in first:
                return "node"
        bash_prefixes = (
            "cd ", "ls ", "cat ", "pwd", "echo ", "python3 ", "python ", "grep ",
            "sed ", "awk ", "mkdir ", "rm ", "cp ", "mv ", "find ", "chmod ", "touch ",
        )
        if probe.startswith(bash_prefixes) or "<<'EOF'" in source or '<<"EOF"' in source:
            return "bash"
        return "python"

    if not language:
        language = guess_language(code)
    if language not in ("python", "bash", "node"):
        # 模型把整段代码误写进 language 且未传 code 时，按代码内容兜底恢复
        if not code.strip() and ("\n" in raw_language or len(raw_language) > 80):
            code = raw_language
            language = guess_language(code)
        else:
            received = raw_language.replace("\n", " ")[:40]
            return (
                f"language 参数无效（收到 {received!r}），只支持 python/bash/node；"
                "代码必须放在 code 参数里，language 只填运行语言（可省略，默认 python）。",
                "参数错误：language 无效",
                False,
                "bad_language",
                None,
            )
    if not code.strip():
        return "code 参数不能为空。", "参数错误：code 为空", False, "empty_code", None
    if len(code.encode("utf-8")) > 100 * 1024:
        return "代码超过 100KB。", "代码过大", False, "code_too_large", None
    try:
        # 检测游客或登录用户当日配额是否还有
        # 还有剩余：继续执行
        # 耗尽：抛出异常
        quota.check(scope.owner_key, guest=False)
    except quota.SandboxQuotaError as exc:
        return str(exc), "配额已用尽", False, "sandbox_quota", None
    payload = {
        "mode": "user",
        "owner_key": scope.owner_key,
        "conversation_id": scope.conversation_id,
        "skill_ids": sorted(scope.skill_ids),
        "kind": "code",
        "language": language,
        "code": code,
        # 设置超时时间
        "timeout_s": settings.sandbox_timeout_s,
    }
    try:
        # 获取执行前的文件快照：{'filePath': (mtime_ns, size)}
        # mtime_ns： 表示文件的最后修改时间
        before = await _snapshot_files(scope)
        # 执行代码
        raw = await client.execute(payload)
        # 获取执行后的文件快照：{'filePath': (mtime_ns, size)}
        after = await _snapshot_files(scope)
        raw["files"] = _workspace_file_refs(scope, before, after, RUN_CODE)
        # 
        result = await _with_artifacts(raw, scope)
        return _render(result)
    except client.SandboxUnavailable as exc:
        detail = str(exc).replace("代码沙箱不可用：", "").strip()
        summary = f"沙箱不可用：{detail[:100]}" if detail else "沙箱不可用"
        return f"代码执行失败：{exc}", summary, False, "sandbox_unavailable", None


async def run_skill_script(args: dict, scope: SandboxScope | None):
    scope = _scope(scope)
    if scope is None:
        return "缺少会话身份，无法执行脚本。", "缺少身份", False, "sandbox_scope_missing", None
    skill_id = str(args.get("skill_id") or "")
    if skill_id not in scope.skill_ids:
        return "该 Skill 未在当前会话选中。", "Skill 未选中", False, "skill_not_selected", None
    rel = PurePosixPath(str(args.get("script") or "").replace("\\", "/"))
    if (
        rel.is_absolute()
        or ".." in rel.parts
        or not rel.parts
        or rel.parts[0] != "scripts"
        or rel.suffix.lower() not in SCRIPT_SUFFIXES
    ):
        return "脚本必须位于 Skill 的 scripts/ 下，且支持 .py/.sh/.js/.mjs/.cjs。", "脚本路径非法", False, "bad_script", None
    with SessionLocal() as db:
        skill = get_visible_enabled(db, skill_id, scope.owner_key)
        if skill is None:
            return "Skill 不存在或已停用。", "Skill 不可用", False, "skill_unavailable", None
        if scope.owner_key.startswith(GUEST_OWNER_PREFIX) and skill.visibility != "public":
            return "游客只能运行公共 Skill。", "无权执行", False, "guest_skill_denied", None
    call_args = [str(value) for value in (args.get("args") or [])][:20]
    guest = scope.owner_key.startswith(GUEST_OWNER_PREFIX)
    try:
        quota.check(scope.owner_key, guest=guest)
    except quota.SandboxQuotaError as exc:
        return str(exc), "配额已用尽", False, "sandbox_quota", None
    payload = {
        "mode": "guest" if guest else "user",
        "owner_key": scope.owner_key,
        "conversation_id": scope.conversation_id,
        "skill_ids": sorted(scope.skill_ids),
        "kind": "skill_script",
        "skill_id": skill_id,
        "script": rel.as_posix(),
        "args": call_args,
        "timeout_s": settings.sandbox_guest_timeout_s if guest else settings.sandbox_timeout_s,
    }
    try:
        before = await _snapshot_files(scope)
        raw = await client.execute(payload)
        after = await _snapshot_files(scope)
        raw["files"] = _workspace_file_refs(scope, before, after, RUN_SKILL_SCRIPT)
        result = await _with_artifacts(raw, scope)
        return _render(result)
    except client.SandboxUnavailable as exc:
        detail = str(exc).replace("代码沙箱不可用：", "").strip()
        summary = f"沙箱不可用：{detail[:100]}" if detail else "沙箱不可用"
        return f"脚本执行失败：{exc}", summary, False, "sandbox_unavailable", None
