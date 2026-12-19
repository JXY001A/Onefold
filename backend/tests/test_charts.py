"""高阶图表：ChartSpec 校验、render_chart 工具、审计保留与知识页图表块。"""

from __future__ import annotations

import asyncio
import json
from uuid import uuid4

import pytest
from pydantic import ValidationError
from sqlalchemy import delete, select

from app.agent.tools.chart_tool import RENDER_CHART, run_render_chart
from app.agent.tools.knowledge_page_tool import _resolve_chart_markers
from app.agent.tools.tool_context import ToolContext
from app.db import SessionLocal
from app.models import (
    Chunk,
    ConversationKnowledgeRef,
    Document,
    DocumentJob,
    KnowledgePage,
    KnowledgePageTag,
    KnowledgePageVersion,
    Run,
    ToolCall,
)
from app.rag.parse import _markdown_blocks
from app.services.charts.markdown import (
    chart_spec_to_text,
    extract_chart_blocks,
    render_chart_block,
    resolve_chart_markers,
    validate_chart_markdown,
)
from app.services.charts.spec import (
    SUPPORTED_CHART_TYPES,
    format_validation_error,
    validate_chart_spec,
)
from app.services.infra.tool_audit import serialize_tool_data


VALID_SPECS = [
    {"type": "line", "title": "趋势", "x": ["a", "b"], "series": [{"name": "s", "data": [1, 2]}]},
    {"type": "area", "title": "面积", "x": ["a", "b"], "stack": True, "series": [{"name": "s", "data": [1, 2]}]},
    {"type": "bar", "title": "柱状", "x": ["a", "b"], "horizontal": True, "series": [{"name": "s", "data": [1, 2]}]},
    {
        "type": "combo", "title": "组合", "smooth": True, "x": ["a", "b"],
        "series": [
            {"name": "s", "type": "bar", "data": [1, 2]},
            # 首日无前值：允许 null 缺失点，且不应触发校验失败
            {"name": "l", "type": "line", "y_axis_index": 1, "data": [None, 4]},
        ],
    },
    {"type": "pie", "title": "饼图", "donut": True, "items": [{"name": "A", "value": 1}, {"name": "B", "value": 2}]},
    {"type": "funnel", "title": "漏斗", "items": [{"name": "A", "value": 3}, {"name": "B", "value": 1}]},
    {"type": "scatter", "title": "散点", "series": [{"name": "s", "data": [[1, 2], [3, 4, 8]]}]},
    {"type": "radar", "title": "雷达", "indicators": [{"name": "A", "max": 10}, {"name": "B", "max": 10}], "series": [{"name": "s", "data": [5, 8]}]},
    {"type": "gauge", "title": "仪表", "value": 72, "min_value": 0, "max_value": 100, "unit": "%"},
    {"type": "heatmap", "title": "热力", "x": ["x1", "x2"], "y": ["y1"], "points": [{"x": "x1", "y": "y1", "value": 3}]},
    {"type": "boxplot", "title": "箱线", "x": ["a"], "series": [{"name": "s", "data": [[1, 2, 3, 4, 5]]}]},
    {"type": "candlestick", "title": "K线", "x": ["d1"], "series": [{"name": "s", "data": [[10, 12, 9, 13]]}]},
]


def test_all_chart_types_validate_and_reject_bad_payloads():
    assert {item["type"] for item in VALID_SPECS} == set(SUPPORTED_CHART_TYPES)
    for spec in VALID_SPECS:
        parsed = validate_chart_spec(spec)
        assert parsed.type == spec["type"]

    bad_cases = [
        {"type": "line", "x": ["a", "b"], "series": [{"data": [1]}]},
        {"type": "pie", "items": [{"name": "A", "value": -1}]},
        {"type": "radar", "indicators": [{"name": "A", "max": 10}], "series": [{"data": [1, 2]}]},
        {"type": "gauge", "value": 120, "min_value": 0, "max_value": 100},
        {"type": "heatmap", "x": ["x1"], "y": ["y1"], "points": [{"x": "x1", "y": "y1", "value": 1}, {"x": "bad", "y": "y1", "value": 2}]},
        {"type": "boxplot", "x": ["a"], "series": [{"data": [[1, 3, 2, 4, 5]]}]},
        {"type": "candlestick", "x": ["d1"], "series": [{"data": [[10, 12, 11, 13]]}]},
        {"type": "line", "x": ["a"], "series": [{"data": [1]}], "unexpected": 1},
        # 整组都是缺失值没有意义，应直接拒绝
        {"type": "line", "x": ["a", "b"], "series": [{"data": [None, None]}]},
        # 单个系列仍拒绝非数字字符串（缺失值请用 null）
        {"type": "bar", "x": ["a"], "series": [{"data": ["N/A"]}]},
    ]
    for spec in bad_cases:
        try:
            validate_chart_spec(spec)
            raise AssertionError(f"应校验失败：{spec}")
        except ValidationError as exc:
            assert format_validation_error(exc)


def test_chart_annotations_validation():
    line = {
        "type": "line",
        "title": "带标注趋势",
        "x": ["d1", "d2", "d3"],
        "series": [{"name": "收盘价", "data": [1, 3, 2]}],
        "annotations": [
            {"kind": "event", "x": "d2", "label": "政策公布后上涨", "direction": "up"},
            {"kind": "range", "x": "d1", "x_end": "d3", "label": "观望期"},
            {"kind": "reference", "y": 2.5, "label": "压力位"},
        ],
    }
    parsed = validate_chart_spec(line)
    assert len(parsed.annotations) == 3
    # 水平柱状图与 K 线同样支持标注，锚点必须落在对应 x 列表
    validate_chart_spec({
        "type": "bar",
        "x": ["A", "B"],
        "horizontal": True,
        "series": [{"name": "s", "data": [1, 2]}],
        "annotations": [{"kind": "event", "x": "B", "label": "事件"}],
    })
    validate_chart_spec({
        "type": "candlestick",
        "x": ["d1", "d2"],
        "series": [{"name": "K", "data": [[10, 12, 9, 13], [12, 11, 10, 13]]}],
        "annotations": [{"kind": "event", "x": "d2", "label": "放量下跌", "direction": "down"}],
    })

    bad_cases = [
        # event 锚点不在 x 列表
        {"type": "line", "x": ["d1"], "series": [{"data": [1]}], "annotations": [{"kind": "event", "x": "d9", "label": "x"}]},
        # range 顺序反了
        {"type": "bar", "x": ["d1", "d2"], "series": [{"data": [1, 2]}], "annotations": [{"kind": "range", "x": "d2", "x_end": "d1", "label": "x"}]},
        # reference 缺少 y
        {"type": "line", "x": ["d1"], "series": [{"data": [1]}], "annotations": [{"kind": "reference", "label": "x"}]},
        # event 不能带 y
        {"type": "line", "x": ["d1"], "series": [{"data": [1]}], "annotations": [{"kind": "event", "x": "d1", "y": 1, "label": "x"}]},
        # 空标签
        {"type": "line", "x": ["d1"], "series": [{"data": [1]}], "annotations": [{"kind": "event", "x": "d1", "label": ""}]},
        # 超过 8 条
        {"type": "line", "x": ["d1"], "series": [{"data": [1]}], "annotations": [{"kind": "event", "x": "d1", "label": f"e{i}"} for i in range(9)]},
        # 非趋势类图表不允许 annotations
        {"type": "pie", "items": [{"name": "A", "value": 1}], "annotations": [{"kind": "event", "x": "A", "label": "x"}]},
    ]
    for spec in bad_cases:
        try:
            validate_chart_spec(spec)
            raise AssertionError(f"标注应校验失败：{spec}")
        except ValidationError as exc:
            assert format_validation_error(exc)


def test_render_chart_tool_returns_chart_result_and_validation_error():
    run_id = str(uuid4())
    ctx = ToolContext(run_id=run_id, query="", step=1)
    text, summary, ok, error, data = asyncio.run(run_render_chart(VALID_SPECS[0], ctx))
    assert ok is True and error is None
    assert data["kind"] == "chart"
    assert data["chart_id"].startswith("c")
    assert data["spec"]["type"] == "line"
    assert f"[[chart:{data['chart_id']}]]" in text

    bad_text, _, bad_ok, bad_error, bad_data = asyncio.run(
        run_render_chart({"type": "line", "x": ["a", "b"], "series": [{"data": [1]}]}, ctx)
    )
    assert bad_ok is False
    assert "长度必须与 x 一致" in bad_text
    assert bad_data["kind"] == "chart_error"
    assert bad_error


def test_tool_audit_preserves_chart_lists_but_clips_other_tools():
    chart_data = {
        "kind": "chart",
        "chart_id": "c1",
        "title": "长图",
        "spec": {
            "type": "line",
            "x": [f"d{i}" for i in range(120)],
            "series": [{"name": "s", "data": list(range(120))}],
        },
    }
    restored = json.loads(serialize_tool_data(chart_data))
    assert len(restored["spec"]["x"]) == 120
    assert len(restored["spec"]["series"][0]["data"]) == 120

    normal = json.loads(serialize_tool_data({"kind": "knowledge_page_search", "items": list(range(80))}))
    assert len(normal["items"]) == 50

    huge = {"kind": "chart", "spec": {"data": ["x" * 1000] * 300}}
    assert json.loads(serialize_tool_data(huge))["truncated"] is True


def test_knowledge_chart_blocks_validation_resolution_and_rag_summary():
    spec = VALID_SPECS[4]
    block = render_chart_block(spec)
    assert "```onefold-chart" in block and '"type": "pie"' in block
    assert extract_chart_blocks(block)[0]["type"] == "pie"
    assert validate_chart_markdown(block)[0]["type"] == "pie"

    resolved = resolve_chart_markers("结论如下：\n\n[[chart:c1]]\n\n结束", {"c1": spec})
    assert "[[chart:c1]]" not in resolved and "onefold-chart" in resolved
    try:
        resolve_chart_markers("[[chart:missing]]", {})
        raise AssertionError("缺少图表应报错")
    except ValueError as exc:
        assert "不存在" in str(exc)
    try:
        validate_chart_markdown('```onefold-chart\n{"type":"pie","items":[]}\n```')
        raise AssertionError("非法图表块应报错")
    except ValueError:
        pass

    blocks = _markdown_blocks(f"# 标题\n\n正文\n\n{block}\n\n结尾")
    joined = "\n".join(item.text for item in blocks)
    assert "图表《饼图》（饼图）" in joined
    assert '"items"' not in joined
    assert "A=1" in joined and "B=2" in joined
    assert "饼图" in chart_spec_to_text(spec)


def test_knowledge_save_resolves_chart_markers_from_current_run():
    owner = f"user:chart-save-{uuid4().hex[:8]}"
    run_id = str(uuid4())
    page_id = None
    try:
        with SessionLocal() as db:
            db.add(Run(id=run_id, owner_key=owner, turn_no=1, status="done"))
            tool_data = {"kind": "chart", "chart_id": "c1", "spec": VALID_SPECS[4]}
            db.add(
                ToolCall(
                    id=str(uuid4()),
                    run_id=run_id,
                    tool_name=RENDER_CHART,
                    data_json=json.dumps(tool_data, ensure_ascii=False),
                    status="ok",
                )
            )
            db.commit()
            resolved = _resolve_chart_markers(db, owner, run_id, "图表：\n\n[[chart:c1]]")
        assert "```onefold-chart" in resolved
        assert '"type": "pie"' in resolved

        try:
            with SessionLocal() as db:
                _resolve_chart_markers(db, owner, run_id, "[[chart:missing]]")
            raise AssertionError("未知 chart_id 应报错")
        except Exception as exc:
            assert "不存在" in str(exc)
    finally:
        with SessionLocal() as db:
            run_ids = [run_id]
            db.execute(delete(ToolCall).where(ToolCall.run_id.in_(run_ids)))
            db.execute(delete(Run).where(Run.id.in_(run_ids)))
            db.commit()
