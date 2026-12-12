"""Trace 采集器：步骤、成本、meta 截断。"""

import json

from app.agent.core.trace import TraceCollector


def test_collector_orders_steps_and_truncates_meta():
    trace = TraceCollector(run_id="r1")
    trace.add(kind="context", name="prepare_context", meta={"blob": "x" * 5000})
    trace.add_model(
        model="deepseek-flash",
        elapsed_ms=12,
        tokens_in=10,
        tokens_out=5,
        cost=None,
        estimated=True,
    )
    assert [step.kind for step in trace.steps] == ["context", "model"]
    assert [step.step for step in trace.steps] == [1, 2]
    meta = json.loads(trace.steps[0].meta_json or "{}")
    assert meta["truncated"] is True
    assert trace.steps[1].tokens_in == 10


def test_collector_records_fallback_and_citation():
    trace = TraceCollector(run_id="r2")
    trace.add_tool("web_search", '{"query":"x"}', False, 20, "timeout")
    trace.add_fallback("web_search", "timeout")
    trace.add_citation([{"valid": True, "document_id": "d1"}, {"valid": False}])
    assert [step.kind for step in trace.steps] == ["tool", "fallback", "citation"]
    meta = json.loads(trace.steps[2].meta_json or "{}")
    assert (meta["count"], meta["valid"], meta["invalid"]) == (2, 1, 1)
