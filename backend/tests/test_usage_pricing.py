"""usage 读取 / 估算与成本配置。"""

from app.config import settings
from app.services.infra.pricing import cost_for
from app.services.infra.usage import estimate_tokens_for, read_usage


def test_read_usage_accepts_openai_and_alt_fields():
    assert read_usage({"prompt_tokens": 10, "completion_tokens": 3}) == (10, 3)
    assert read_usage({"input_tokens": 4, "output_tokens": 2}) == (4, 2)
    assert read_usage(None) == (0, 0)


def test_estimate_tokens_for_messages_and_output():
    tokens_in, tokens_out = estimate_tokens_for(
        [{"role": "user", "content": "你好"}], "结论"
    )
    assert tokens_in > 0
    assert tokens_out > 0


def test_cost_is_unconfigured_by_default(monkeypatch):
    monkeypatch.setattr(settings, "pricing_input_per_mtok", None)
    monkeypatch.setattr(settings, "pricing_output_per_mtok", None)
    assert cost_for(100, 50) == (None, "unconfigured")


def test_cost_uses_configured_rates(monkeypatch):
    monkeypatch.setattr(settings, "pricing_input_per_mtok", 1.0)
    monkeypatch.setattr(settings, "pricing_output_per_mtok", 2.0)
    monkeypatch.setattr(settings, "pricing_version", "test-v1")
    assert cost_for(1_000_000, 1_000_000) == (3.0, "test-v1")
