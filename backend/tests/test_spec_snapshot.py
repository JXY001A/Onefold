"""RunSpec 预设：角色映射、生效字段与可序列化快照。"""

import json

from app.agent.core.spec import resolve_run_spec
from app.config import settings


def test_guest_uses_demo_preset_with_limited_tools(monkeypatch):
    monkeypatch.setattr(settings, "search_enabled", True)
    monkeypatch.setattr(settings, "rag_enabled", True)
    spec = resolve_run_spec("guest")
    assert spec.preset == "demo"
    assert spec.tools == ("web_search",)
    assert spec.max_steps == 20
    assert spec.temperature == 0.7
    assert spec.memory_enabled is True
    assert {"item": "fetch_url", "reason": "guest_demo"} in spec.excluded
    assert "conversation_history" in spec.internal_tools
    assert "memory_search" in spec.internal_tools
    assert "todo_write" in spec.internal_tools


def test_member_uses_default_preset():
    spec = resolve_run_spec("member")
    assert spec.preset == "default"
    assert spec.history_enabled is True
    assert settings.agent_max_steps == 40
    assert spec.max_steps == settings.agent_max_steps


def test_experiment_is_fresh_and_memory_off():
    spec = resolve_run_spec("member", preset="experiment")
    assert spec.preset == "experiment"
    assert spec.history_enabled is False
    assert spec.memory_enabled is False


def test_spec_json_contains_requested_sections():
    data = json.loads(resolve_run_spec("member").to_json())
    assert data["version"] == 1
    assert data["system_prompt_hash"].startswith("sha256:")
    assert {"enabled", "turns"} <= set(data["history"])
    assert {"history", "rag", "memory", "tool_result", "full_runs"} <= set(data["budgets"])
    assert data["temperature"] == 0.7
    assert "todo_write" in data["internal_tools"]


def test_temperature_comes_from_settings(monkeypatch):
    monkeypatch.setattr(settings, "model_temperature", 0.2)
    spec = resolve_run_spec("member")
    assert spec.temperature == 0.2
