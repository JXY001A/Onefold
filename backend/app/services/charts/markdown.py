"""知识页 Markdown 中的图表块：`onefold-chart` 围栏与 `[[chart:id]]` 占位符处理。"""

from __future__ import annotations

import json
import re

from pydantic import ValidationError

from .spec import ChartSpecAdapter, SUPPORTED_CHART_TYPES, chart_spec_to_dict

CHART_FENCE = "onefold-chart"
MAX_CHARTS_PER_PAGE = 8

_CHART_BLOCK_RE = re.compile(r"```onefold-chart[ \t]*\r?\n(.*?)\r?\n```", re.S)
_CHART_MARKER_RE = re.compile(r"\[\[chart:([A-Za-z0-9_-]+)\]\]")

_TYPE_LABELS = {
    "line": "折线图",
    "area": "面积图",
    "bar": "柱状图",
    "combo": "柱线组合图",
    "pie": "饼图",
    "scatter": "散点图",
    "radar": "雷达图",
    "funnel": "漏斗图",
    "gauge": "仪表盘",
    "heatmap": "热力图",
    "boxplot": "箱线图",
    "candlestick": "K线图",
}


def render_chart_block(spec: dict) -> str:
    """把已校验 ChartSpec 渲染成知识页内可持久化的 onefold-chart 代码块。"""
    clean = chart_spec_to_dict(ChartSpecAdapter.validate_python(spec))
    body = json.dumps(clean, ensure_ascii=False, indent=2)
    return f"```{CHART_FENCE}\n{body}\n```"


def extract_chart_blocks(markdown: str) -> list[dict]:
    """解析并校验 Markdown 中所有 onefold-chart 块；非法时抛 ValueError。"""
    content = markdown or ""
    blocks: list[dict] = []
    for index, match in enumerate(_CHART_BLOCK_RE.finditer(content), 1):
        raw = match.group(1).strip()
        try:
            parsed = json.loads(raw)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"第 {index} 个图表块不是合法 JSON：{exc}") from exc
        try:
            spec = ChartSpecAdapter.validate_python(parsed)
        except ValidationError as exc:
            loc = ".".join(str(part) for part in ((exc.errors()[0].get("loc") or ()) if exc.errors() else ()))
            message = exc.errors()[0].get("msg") if exc.errors() else str(exc)
            raise ValueError(f"第 {index} 个图表块校验失败（{loc}: {message}）") from exc
        blocks.append(chart_spec_to_dict(spec))
    if len(blocks) > MAX_CHARTS_PER_PAGE:
        raise ValueError(f"知识页最多保存 {MAX_CHARTS_PER_PAGE} 个图表")
    return blocks


def validate_chart_markdown(markdown: str, *, allow_markers: bool = False) -> list[dict]:
    """知识页 Markdown 保存前校验：图表块必须合法，默认不允许残留未解析占位符。"""
    blocks = extract_chart_blocks(markdown)
    if not allow_markers and _CHART_MARKER_RE.search(markdown or ""):
        raise ValueError("存在未解析的图表引用 [[chart:...]]，请先调用 render_chart 生成图表")
    return blocks


def resolve_chart_markers(markdown: str, chart_specs: dict[str, dict]) -> str:
    """把正文中的 [[chart:id]] 替换为已校验的 onefold-chart 块。"""
    content = markdown or ""

    def repl(match: re.Match) -> str:
        chart_id = match.group(1)
        spec = chart_specs.get(chart_id)
        if spec is None:
            raise ValueError(f"图表引用不存在：{chart_id}（请先调用 render_chart 生成）")
        return render_chart_block(spec)

    resolved = _CHART_MARKER_RE.sub(repl, content)
    validate_chart_markdown(resolved)
    return resolved


def chart_spec_to_text(spec: dict) -> str:
    """把 ChartSpec 转成适合 RAG 检索的简短文本摘要，不索引原始 JSON。"""
    chart_type = str(spec.get("type") or "")
    title = str(spec.get("title") or "").strip()
    label = _TYPE_LABELS.get(chart_type, "图表")
    head = f"图表《{title}》（{label}）" if title else f"图表（{label}）"
    parts: list[str] = [head]
    if chart_type in {"line", "area", "bar", "combo"}:
        x = spec.get("x") or []
        if x:
            parts.append(f"横轴 {len(x)} 项：{'、'.join(str(v) for v in x[:8])}{'…' if len(x) > 8 else ''}")
        for series in (spec.get("series") or [])[:6]:
            name = str(series.get("name") or "系列")
            data = series.get("data") or []
            values = "、".join(f"{v:g}" if isinstance(v, (int, float)) else str(v) for v in data[:12])
            suffix = "…" if len(data) > 12 else ""
            parts.append(f"{name}：{values}{suffix}")
    elif chart_type in {"pie", "funnel"}:
        items = spec.get("items") or []
        parts.append("；".join(f"{item.get('name')}={item.get('value')}" for item in items[:12]))
    elif chart_type == "scatter":
        for series in (spec.get("series") or [])[:6]:
            name = str(series.get("name") or "系列")
            points = series.get("data") or []
            parts.append(f"{name}：{len(points)} 个点")
    elif chart_type == "radar":
        indicators = [str(item.get("name") or "") for item in (spec.get("indicators") or [])]
        parts.append("维度：" + "、".join(indicators))
        for series in (spec.get("series") or [])[:3]:
            values = "、".join(str(v) for v in (series.get("data") or []))
            parts.append(f"{series.get('name') or '系列'}：{values}")
    elif chart_type == "gauge":
        unit = str(spec.get("unit") or "")
        parts.append(
            f"当前值 {spec.get('value')}{unit}，范围 {spec.get('min_value')}~{spec.get('max_value')}{unit}"
        )
    elif chart_type == "heatmap":
        points = spec.get("points") or []
        parts.append(f"维度：{'、'.join(spec.get('x') or [])} × {'、'.join(spec.get('y') or [])}")
        summary = "；".join(
            f"({p.get('x')},{p.get('y')})={p.get('value')}" for p in points[:12]
        )
        if summary:
            parts.append(summary + ("…" if len(points) > 12 else ""))
    elif chart_type == "boxplot":
        for series in (spec.get("series") or [])[:4]:
            parts.append(str(series.get("name") or "系列"))
    elif chart_type == "candlestick":
        x = spec.get("x") or []
        if x:
            parts.append(f"时间区间：{x[0]} ~ {x[-1]}（{len(x)} 根）")
        for series in (spec.get("series") or [])[:3]:
            parts.append(str(series.get("name") or "系列"))
    return "；".join(part for part in parts if part)[:3000]
