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
    """同步执行一次 code / skill_script：建一次性容器 → 启动 → 等结果（超时强杀）→ 收日志 → 销毁。

    四段核心逻辑：
    1. 挂载准备：游客 /workspace 用 32m tmpfs（不留痕）；登录用户挂宿主
       data/workspaces/<conversation_id>（先查目录配额），skill 目录只读挂到 /skills/<id>；
    2. 构造命令：kind=code 把代码写进 .onefold/runs 临时文件执行、finally 时删除；
       kind=skill_script 直接执行 /skills/<id>/scripts/*；
    3. 容器硬隔离：无网络、根文件系统只读、非 root(10001)、cap_drop ALL、内存/CPU/PID 限额；
    4. 收尾清理：finally 里 force remove 容器并删临时运行文件，永远不残留。

    输入 payload 例：
        {"mode": "user", "owner_key": "user:3", "conversation_id": "conv-abc",
         "skill_ids": [], "kind": "code", "language": "python",
         "code": "print(1 + 1)", "timeout_s": 15}
    输出例：
        {"ok": True, "artifacts": [], "exit_code": 0, "stdout": "2\n", "stderr": "",
         "truncated": False, "timed_out": False, "duration_ms": 820}
    """
    guest = payload["mode"] == "guest"
    conversation_id = _clean_id(str(payload["conversation_id"]), "conversation_id")
    skill_ids = list(payload.get("skill_ids") or [])
    if guest:
        skill_ids = [s for s in skill_ids if s]
    started = time.monotonic()
    try:
        # 创建 Docker 客户端
        client = docker.from_env()
    except docker.errors.DockerException as exc:
        raise SandboxRunError(f"代码沙箱不可用：{exc}") from exc
    try:
        # 准备工作区目录
        workspace = host_data() / "workspaces" / conversation_id
        # 准备 Skill 挂载目录
        volumes = skill_mounts(skill_ids)
        # 定义临时文件目录
    except PathError as exc:
        raise SandboxRunError(str(exc)) from exc
    # /tmp 固定为内存盘：可写但禁止执行、上限 64m
    # 游客的 /workspace 也用 32m tmpfs，不挂宿主目录：例 游客代码写 /workspace/a.txt
    # 只存在容器内存，容器删除即消失，不污染宿主磁盘
    tmpfs = {"/tmp": "rw,noexec,nosuid,nodev,size=64m,mode=1777"}
    if guest:
        tmpfs["/workspace"] = "rw,nosuid,nodev,size=32m,mode=1777"
    else:
        # 登录用户：宿主 data/workspaces/<conversation_id> 读写挂到 /workspace，
        # 挂前先查工作区配额防写爆磁盘；例 容器写 /workspace/report.html
        # 即落到宿主对应会话目录，快照与下载接口都能看到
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

    # 按任务类型构造命令：
    # - code：代码落到工作区 .onefold/runs/run-<uuid>.py 临时文件，命令直接执行该路径，
    #   例 python -I -B /workspace/.onefold/runs/run-1a2b3c.py（finally 中删除该临时文件）
    # - skill_script：脚本从只读挂载的 /skills/<id>/ 里取，args 依次追加为命令行参数，
    #   例 python -I -B /skills/s1/scripts/main.py --flag value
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
    # 容器隔离边界（缺一不可）：network_mode=none 无网络、read_only 根文件系统只读
    # （仅 /tmp 与 /workspace 可写）、非 root(10001)、cap_drop ALL 清空 capabilities、
    # no-new-privileges 禁提权、ipc_mode=none、内存/CPU/PID/ulimit 限额防 fork 炸弹，
    # 日志限 1m*1 防写爆宿主
    # 例：code 里 socket.connect 或写 /etc/hosts 直接报错；fork 循环被 pids_limit=64 拦住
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
        # 创建并启动一次性容器；wait 阻塞到进程退出，超时抛异常
        # 例：timeout_s=15 的脚本跑到第 16 秒 → wait 异常 → kill 容器且 timed_out=True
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
        # 收尾必做两件事：强删容器（防残留占资源）、删 code 临时运行文件
        # （.onefold 不进快照，但临时脚本留着会累积，例 .onefold/runs/run-1a2b3c.py 此处删除）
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

    # 输出按上限截断（多取 1 字节用于判断是否超限）；登录用户超限时把完整
    # stdout+stderr 落到 .onefold/output/<run_id>.log 供回查，游客不落盘
    # 例：stdout 150KB、cap=64KB → 返回前 64KB 且 truncated=True，
    # 完整内容写入 data/workspaces/<cid>/.onefold/output/<run_id>.log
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
    # 收集工作区 artifacts/ 下的产物（最多 20 个、单个 ≤50MB，含 sha256），游客不收集；
    # 上层 sandbox_tool._with_artifacts 再把它注册成可下载的文件引用
    # 例：代码写 /workspace/artifacts/chart.png → 此处返回 [{"path": "chart.png", ...}]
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
