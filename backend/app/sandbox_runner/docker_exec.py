"""一次性 Docker 执行器：参数列表、资源限制、超时清理。"""

from __future__ import annotations

import os
import re
import time
from uuid import uuid4

import docker
from docker.types import LogConfig, Ulimit

from app.config import settings
from app.services.sandbox import path_safety
from .runtime_paths import (
    SCRIPT_META,
    PathError,
    collect_artifacts,
    host_data,
    prepare_code_file,
    script_path,
    skill_mounts,
    workspace_size,
)

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
LANG_META = {
    "python": ("sandbox_python_image", ".py", ["python", "-I", "-B"]),
    "bash": ("sandbox_python_image", ".sh", ["bash"]),
    "node": ("sandbox_python_image", ".js", ["node"]),
}


class SandboxRunError(ValueError):
    pass




def _clean_id(value: str, label: str) -> str:
    if not ID_RE.fullmatch(value or ""):
        raise SandboxRunError(f"非法 {label}")
    return value




def _limits(guest: bool, timeout_s: int) -> dict:
    mem = settings.sandbox_guest_memory_mb if guest else settings.sandbox_memory_mb
    return {
        "mem_limit": f"{mem}m",
        "memswap_limit": f"{mem}m",
        "nano_cpus": int(settings.sandbox_cpus * 1_000_000_000),
        "pids_limit": 64,
        "ulimits": [
            Ulimit(name="nofile", soft=128, hard=128),
            Ulimit(name="fsize", soft=16 * 1024 * 1024, hard=16 * 1024 * 1024),
            Ulimit(name="core", soft=0, hard=0),
        ],
        "timeout": max(1, min(int(timeout_s), 60)),
    }


def run_sandbox(payload: dict) -> dict:
    guest = payload["mode"] == "guest"
    conversation_id = _clean_id(str(payload["conversation_id"]), "conversation_id")
    skill_ids = list(payload.get("skill_ids") or [])
    if guest:
        skill_ids = [s for s in skill_ids if s]
    started = time.monotonic()
    try:
        client = docker.from_env()
    except docker.errors.DockerException as exc:
        raise SandboxRunError(f"代码沙箱不可用：{exc}") from exc
    try:
        workspace = host_data() / "workspaces" / conversation_id
        volumes = skill_mounts(skill_ids)
    except PathError as exc:
        raise SandboxRunError(str(exc)) from exc
    tmpfs = {"/tmp": "rw,noexec,nosuid,nodev,size=64m,mode=1777"}
    if guest:
        tmpfs["/workspace"] = "rw,nosuid,nodev,size=32m,mode=1777"
    else:
        workspace.mkdir(parents=True, exist_ok=True)
        if workspace.is_symlink():
            raise SandboxRunError("会话工作区非法")
        used_bytes = workspace_size(workspace)
        limit_bytes = settings.sandbox_workspace_mb * 1024 * 1024
        if used_bytes > limit_bytes:
            raise SandboxRunError(
                f"会话工作区已超过配额（{used_bytes / 1024 / 1024:.1f}MB / 上限 {settings.sandbox_workspace_mb}MB）"
            )
        volumes[str(workspace)] = {"bind": "/workspace", "mode": "rw"}

    if payload["kind"] == "code":
        language = str(payload.get("language") or "")
        if language not in LANG_META:
            raise SandboxRunError("language 只支持 python/bash/node")
        if guest:
            raise SandboxRunError("游客只能执行 Skill 自带脚本")
        try:
            path = prepare_code_file(
                workspace,
                f"run-{uuid4().hex}{LANG_META[language][1]}",
                str(payload.get("code") or ""),
            )
        except Exception as exc:
            raise SandboxRunError("无法创建工作区运行文件") from exc
        image_key, _, command = LANG_META[language]
        command = command + [path]
    else:
        skill_id = _clean_id(str(payload.get("skill_id") or ""), "skill_id")
        if skill_id not in skill_ids:
            raise SandboxRunError("Skill 未在当前会话选中")
        try:
            path, suffix = script_path(skill_id, str(payload.get("script") or ""))
        except PathError as exc:
            raise SandboxRunError(str(exc)) from exc
        image_key, command = SCRIPT_META[suffix]
        command = command + [path] + [str(arg) for arg in payload.get("args") or []]

    image = getattr(settings, image_key)
    limits = _limits(guest, int(payload.get("timeout_s") or settings.sandbox_timeout_s))
    options = {
        "image": image,
        "name": f"onefold-sbx-{uuid4().hex[:12]}",
        "command": command,
        "detach": True,
        "network_mode": "none",
        "read_only": True,
        "ipc_mode": "none",
        "init": True,
        "cap_drop": ["ALL"],
        "security_opt": ["no-new-privileges"],
        "user": "10001:10001",
        "working_dir": "/workspace",
        "environment": {"HOME": "/tmp", "PYTHONDONTWRITEBYTECODE": "1"},
        "volumes": volumes,
        "tmpfs": tmpfs,
        "log_config": LogConfig(
            type=LogConfig.types.JSON,
            config={"max-size": "1m", "max-file": "1"},
        ),
        "mem_limit": limits["mem_limit"],
        "memswap_limit": limits["memswap_limit"],
        "nano_cpus": limits["nano_cpus"],
        "pids_limit": limits["pids_limit"],
        "ulimits": limits["ulimits"],
    }
    if os.environ.get("SANDBOX_APPARMOR"):
        options["security_opt"].append("apparmor=docker-default")

    container = None
    timed_out = False
    exit_code = -1
    try:
        container = client.containers.create(**options)
        container.start()
        try:
            exit_code = int(container.wait(timeout=limits["timeout"]).get("StatusCode", -1))
        except Exception:  # noqa: BLE001 - Docker wait 超时/连接异常
            timed_out = True
            try:
                container.kill()
            except Exception:
                pass
            exit_code = -1
        stdout = container.logs(stdout=True, stderr=False)
        stderr = container.logs(stdout=False, stderr=True)
    except docker.errors.DockerException as exc:
        raise SandboxRunError(f"代码沙箱不可用：{exc}") from exc
    finally:
        if container is not None:
            try:
                container.remove(force=True)
            except Exception:
                pass
        if payload["kind"] == "code":
            try:
                rel = str(path).removeprefix("/workspace/")
                workspace.joinpath(rel).unlink(missing_ok=True)
            except Exception:
                pass

    cap = (
        settings.sandbox_guest_max_output_bytes
        if guest
        else settings.sandbox_max_output_bytes
    )
    out = (stdout or b"")[: cap + 1]
    err = (stderr or b"")[: cap + 1]
    truncated = len(stdout or b"") > cap or len(stderr or b"") > cap
    if not guest and truncated:
        try:
            full = (stdout or b"") + b"\n" + (stderr or b"")
            run_id = re.sub(r"[^A-Za-z0-9_-]", "", str(payload.get("run_id") or ""))
            path_safety.write_beneath(
                workspace,
                (".onefold", "output", f"{run_id or uuid4().hex}.log"),
                full,
            )
        except Exception:
            pass
    artifacts = [] if guest else collect_artifacts(workspace)
    return {
        "ok": not timed_out and exit_code == 0,
        "artifacts": artifacts,
        "exit_code": exit_code,
        "stdout": out.decode("utf-8", "replace"),
        "stderr": err.decode("utf-8", "replace"),
        "truncated": truncated,
        "timed_out": timed_out,
        "duration_ms": int((time.monotonic() - started) * 1000),
    }
