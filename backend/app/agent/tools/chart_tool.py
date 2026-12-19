"""render_chart 工具：把模型生成的 ChartSpec 校验、标准化并交给前端渲染。"""

from __future__ import annotations

import json
from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import ToolCall
from app.services.charts.spec import (
    SUPPORTED_CHART_TYPES,
    chart_spec_to_dict,
    format_validation_error,
    validate_chart_spec,
)

RENDER_CHART = "render_chart"
MAX_CHARTS_PER_RUN = 4

_TYPE_HELP = (
    "line/area/bar/combo/scatter 使用 x + series；pie/funnel 使用 items；radar 使用 indicators + series；"
    "gauge 使用 value/min_value/max_value；heatmap 使用 x/y/points；boxplot 使用 x + 五数 series；"
    "candlestick 使用 x + [open,close,low,high] series。"
)

RENDER_CHART_SPEC = {
    "type": "function",
    "function": {
        "name": RENDER_CHART,
        "description": "生成可在会话中交互展示的统计图表（ECharts 渲染）。"
        f"支持类型：{', '.join(SUPPORTED_CHART_TYPES)}。{_TYPE_HELP}"
        "数据必须来自检索结果或用户输入，禁止编造；同一回答建议不超过 3 张图。"
        "成功后返回 chart_id，请在最终正文中单独一行写 [[chart:chart_id]] 引用，不要输出图表 JSON。",
        "parameters": {
            "type": "object",
            "properties": {
                "type": {
                    "type": "string",
                    "enum": list(SUPPORTED_CHART_TYPES),
                    "description": "图表类型；选型：趋势 line/area，对比 bar，组合 combo，占比 pie，关系 scatter，多维 radar，转化 funnel，指标 gauge，矩阵 heatmap，分布 boxplot，行情 candlestick",
                },
                "title": {"type": "string", "description": "图表标题，可选，最长 80 字"},
                "x": {
                    "type": "array",
                    "items": {"anyOf": [{"type": "string"}, {"type": "number"}]},
                    "description": "横轴/分类轴（line/area/bar/combo/boxplot/candlestick 必填；heatmap 用 x 字段传字符串分类）",
                },
                "x_axis_name": {"type": "string", "description": "横轴名称，可选"},
                "y_axis_name": {"type": "string", "description": "纵轴名称/单位，可选"},
                "secondary_y_axis_name": {"type": "string", "description": "combo 第二纵轴名称，可选"},
                "annotations": {
                    "type": "array",
                    "description": "仅 line/area/bar/combo/candlestick 支持，最多 8 条。用于标注事件、区间或参考线；event/range 的 x/x_end 必须出现在 x 列表中；只有用户提供或检索到明确事件时才标注，不得编造事件原因。",
                    "maxItems": 8,
                    "items": {
                        "type": "object",
                        "properties": {
                            "kind": {
                                "type": "string",
                                "enum": ["event", "range", "reference"],
                                "description": "event=某 x 事件竖线；range=x 到 x_end 区间高亮；reference=水平参考线",
                            },
                            "label": {"type": "string", "description": "标注文案，最长 120 字；图上建议不超过 18 字，简洁写清事件/现象，详细解释放正文"},
                            "x": {"anyOf": [{"type": "string"}, {"type": "number"}], "description": "event/range 的起点 x，必须出现在 x 列表中"},
                            "x_end": {"anyOf": [{"type": "string"}, {"type": "number"}], "description": "range 的终点 x，必须出现在 x 列表中且不早于 x"},
                            "y": {"type": "number", "description": "reference 水平参考线数值"},
                            "direction": {
                                "type": "string",
                                "enum": ["up", "down", "neutral"],
                                "description": "标注方向配色：up 上涨、down 下跌、neutral 中性（默认）",
                            },
                        },
                        "required": ["kind", "label"],
                    },
                },
                "horizontal": {"type": "boolean", "description": "bar 是否横向柱状，默认 false"},
                "stack": {"type": "boolean", "description": "area/bar 是否堆积，默认 false"},
                "smooth": {"type": "boolean", "description": "line/area/combo 是否平滑曲线（combo 作用于折线系列），默认 false"},
                "donut": {"type": "boolean", "description": "pie 是否环形图，默认 false"},
                "rose": {"type": "boolean", "description": "pie 是否南丁格尔玫瑰图，默认 false"},
                "value": {"type": "number", "description": "gauge 当前值"},
                "min_value": {"type": "number", "description": "gauge 最小值，默认 0"},
                "max_value": {"type": "number", "description": "gauge 最大值，默认 100"},
                "unit": {"type": "string", "description": "gauge 单位，可选"},
                "series": {
                    "type": "array",
                    "description": "数据系列；data 类型随图表类型变化（数字数组/坐标数组/五数/K线 OHLC）",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string"},
                            "type": {"type": "string", "enum": ["bar", "line"], "description": "仅 combo 使用"},
                            "y_axis_index": {"type": "integer", "enum": [0, 1], "description": "仅 combo 使用，0 主/1 副轴"},
                            "data": {
                                "type": "array",
                                "items": {},
                                "description": "line/area/bar/combo 传数字数组，缺失点用 null，至少保留一个有效数字；scatter 传 [x,y] 或 [x,y,size]；boxplot 传五数；candlestick 传 [open,close,low,high]",
                            },
                        },
                        "required": ["data"],
                    },
                },
                "items": {
                    "type": "array",
                    "description": "pie/funnel 的占比项 [{name,value}]",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string"},
                            "value": {"type": "number"},
                        },
                        "required": ["name", "value"],
                    },
                },
                "indicators": {
                    "type": "array",
                    "description": "radar 维度 [{name,max}]",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string"},
                            "max": {"type": "number"},
                        },
                        "required": ["name", "max"],
                    },
                },
                "y": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "heatmap 纵轴分类列表",
                },
                "points": {
                    "type": "array",
                    "description": "heatmap 数据点 [{x,y,value}]",
                    "items": {
                        "type": "object",
                        "properties": {
                            "x": {"type": "string"},
                            "y": {"type": "string"},
                            "value": {"type": "number"},
                        },
                        "required": ["x", "y", "value"],
                    },
                },
            },
            "required": ["type"],
        },
    },
}


def chart_audit_args(raw_args: str, args: dict) -> str:
    """工具审计只存参数摘要，完整 spec 在 data_json 中保存，避免重复大字段。"""
    spec = args if isinstance(args, dict) else {}
    series = spec.get("series") if isinstance(spec.get("series"), list) else []
    items = spec.get("items") if isinstance(spec.get("items"), list) else []
    points = spec.get("points") if isinstance(spec.get("points"), list) else []
    summary = {
        "type": spec.get("type"),
        "title": spec.get("title"),
        "series_count": len(series),
        "items_count": len(items),
        "points_count": len(points),
        "x_count": len(spec.get("x") or []) if isinstance(spec.get("x"), list) else 0,
    }
    return json.dumps(summary, ensure_ascii=False)


def chart_target(args: dict, data: dict | None) -> str:
    """执行卡上展示图表标题或类型。"""
    title = (data or {}).get("title") or args.get("title") or ""
    return str(title or args.get("type") or "图表")[:80]


async def run_render_chart(args: dict, ctx) -> tuple:
    """校验 ChartSpec、限制单轮图表数量，并返回可交给前端渲染的标准化 spec。"""
    try:
        spec = validate_chart_spec(args)
    except ValidationError as exc:
        detail = format_validation_error(exc)
        return (
            f"图表参数校验失败：{detail}。请按支持的 ChartSpec 字段修正后重新调用 render_chart。",
            "图表参数不合法",
            False,
            detail,
            {"kind": "chart_error", "errors": detail.split("；")},
        )

    if ctx.run_id:
        with SessionLocal() as db:
            count = db.scalar(
                select(func.count())
                .select_from(ToolCall)
                .where(ToolCall.run_id == ctx.run_id, ToolCall.tool_name == RENDER_CHART)
            ) or 0
        if int(count) >= MAX_CHARTS_PER_RUN:
            message = f"单轮最多生成 {MAX_CHARTS_PER_RUN} 张图表，请合并或精简图表后再调用。"
            return message, "图表数量超限", False, message, {"kind": "chart_error", "errors": [message]}

    chart_id = f"c{uuid4().hex[:8]}"
    normalized = chart_spec_to_dict(spec)
    title = str(getattr(spec, "title", "") or "图表")
    data = {
        "kind": "chart",
        "chart_id": chart_id,
        "chart_type": getattr(spec, "type", ""),
        "title": title,
        "spec": normalized,
    }
    text = (
        f"图表已生成（chart_id={chart_id}，类型={getattr(spec, 'type', '')}，标题={title}）。"
        f"请在最终正文中单独一行写 [[chart:{chart_id}]] 引用图表；不要重复输出图表 JSON，也不要声称用户已看到图片。"
    )
    return text, f"生成{title}", True, None, data
