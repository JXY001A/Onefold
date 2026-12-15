"""Docker 执行器：安全参数、镜像选择与清理路径。"""

from pathlib import Path
from uuid import uuid4

import pytest

from app.config import settings
from app.sandbox_runner import docker_exec


class FakeContainer:
    def __init__(self):
        self.started = False
        self.removed = False

    def start(self):
        self.started = True

    def wait(self, timeout=None):
        return {"StatusCode": 0}

    def logs(self, stdout=True, stderr=False):
        return b"hello" if stdout else b""

    def remove(self, force=False):
        self.removed = True

    def kill(self):
        pass


class FakeContainers:
    def __init__(self, container):
        self.container = container
        self.options = None

    def create(self, **kwargs):
        self.options = kwargs
        return self.container


class FakeDocker:
    def __init__(self, container):
        self.containers = FakeContainers(container)


def test_user_code_uses_hardened_docker_flags(monkeypatch, tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    monkeypatch.setattr(settings, "sandbox_host_data_dir", str(data))
    container = FakeContainer()
    fake = FakeDocker(container)
    monkeypatch.setattr(docker_exec.docker, "from_env", lambda: fake)

    result = docker_exec.run_sandbox({
        "mode": "user",
        "owner_key": "user:u1",
        "conversation_id": "conv-1",
        "skill_ids": [],
        "kind": "code",
        "language": "python",
        "code": "print('hello')",
        "run_id": "run-1",
        "timeout_s": 5,
    })
    assert result["ok"] is True
    assert container.started and container.removed
    options = fake.containers.options
    assert options["network_mode"] == "none"
    assert options["read_only"] is True
    assert options["cap_drop"] == ["ALL"]
    assert "no-new-privileges" in options["security_opt"]
    assert options["user"] == "10001:10001"
    assert options["working_dir"] == "/workspace"
    assert options["command"][-1].endswith(".py")
    assert options["image"] == settings.sandbox_python_image


def test_node_code_reuses_shared_sandbox_image(monkeypatch, tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    monkeypatch.setattr(settings, "sandbox_host_data_dir", str(data))
    container = FakeContainer()
    fake = FakeDocker(container)
    monkeypatch.setattr(docker_exec.docker, "from_env", lambda: fake)

    result = docker_exec.run_sandbox({
        "mode": "user",
        "owner_key": "user:u1",
        "conversation_id": "conv-node",
        "skill_ids": [],
        "kind": "code",
        "language": "node",
        "code": "console.log('hello')",
        "run_id": "run-node",
        "timeout_s": 5,
    })
    assert result["ok"] is True
    options = fake.containers.options
    assert options["image"] == settings.sandbox_python_image
    assert options["command"][0] == "node"
    assert options["command"][-1].endswith(".js")
    assert options["network_mode"] == "none"
    assert options["read_only"] is True


def test_node_skill_script_reuses_shared_sandbox_image(monkeypatch, tmp_path):
    data = tmp_path / "data"
    skill_id = str(uuid4())
    script_dir = data / "skills" / skill_id / "scripts"
    script_dir.mkdir(parents=True)
    (script_dir / "run.mjs").write_text("console.log('x')", encoding="utf-8")
    monkeypatch.setattr(settings, "sandbox_host_data_dir", str(data))
    container = FakeContainer()
    fake = FakeDocker(container)
    monkeypatch.setattr(docker_exec.docker, "from_env", lambda: fake)

    result = docker_exec.run_sandbox({
        "mode": "user",
        "owner_key": "user:u1",
        "conversation_id": "conv-node-script",
        "skill_ids": [skill_id],
        "kind": "skill_script",
        "skill_id": skill_id,
        "script": "scripts/run.mjs",
        "args": [],
        "timeout_s": 5,
    })
    assert result["ok"] is True
    options = fake.containers.options
    assert options["image"] == settings.sandbox_python_image
    assert options["command"][0] == "node"
    assert f"/skills/{skill_id}/scripts/run.mjs" in options["command"]


def test_guest_skill_script_uses_tmpfs_workspace(monkeypatch, tmp_path):
    data = tmp_path / "data"
    skill_id = str(uuid4())
    script_dir = data / "skills" / skill_id / "scripts"
    script_dir.mkdir(parents=True)
    (script_dir / "run.py").write_text("print('x')", encoding="utf-8")
    monkeypatch.setattr(settings, "sandbox_host_data_dir", str(data))
    container = FakeContainer()
    fake = FakeDocker(container)
    monkeypatch.setattr(docker_exec.docker, "from_env", lambda: fake)

    result = docker_exec.run_sandbox({
        "mode": "guest",
        "owner_key": "guest:g1",
        "conversation_id": "conv-guest",
        "skill_ids": [skill_id],
        "kind": "skill_script",
        "skill_id": skill_id,
        "script": "scripts/run.py",
        "args": ["a"],
        "timeout_s": 5,
    })
    assert result["ok"] is True
    options = fake.containers.options
    assert "/workspace" in options["tmpfs"]
    assert all(
        not str(key).startswith(str(data / "workspaces"))
        for key in options["volumes"]
    )
    assert options["command"][0] == "python"
    assert f"/skills/{skill_id}/scripts/run.py" in options["command"]


class TimeoutContainer(FakeContainer):
    def wait(self, timeout=None):
        raise RuntimeError("timeout")


def test_timeout_still_removes_container(monkeypatch, tmp_path):
    data = tmp_path / "data"
    data.mkdir()
    monkeypatch.setattr(settings, "sandbox_host_data_dir", str(data))
    container = TimeoutContainer()
    fake = FakeDocker(container)
    monkeypatch.setattr(docker_exec.docker, "from_env", lambda: fake)
    result = docker_exec.run_sandbox({
        "mode": "user",
        "owner_key": "user:u1",
        "conversation_id": "conv-timeout",
        "skill_ids": [],
        "kind": "code",
        "language": "python",
        "code": "print(1)",
        "timeout_s": 1,
    })
    assert result["timed_out"] is True
    assert container.removed is True
