"""会话图表的统一 ChartSpec：Pydantic 是唯一 schema 真源。

模型只通过 render_chart 工具提交精简后的图表描述，不直接生成 ECharts option；
前端再把校验通过的 ChartSpec 转换成 ECharts 配置。
"""

from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError, field_validator, model_validator

MAX_SERIES = 6
MAX_POINTS = 200
MAX_PIE_ITEMS = 12
MAX_RADAR_INDICATORS = 8
MAX_HEATMAP_POINTS = 500
MAX_ANNOTATIONS = 8
MAX_ANNOTATION_LABEL = 120
MAX_TITLE = 80
MAX_LABEL = 60
MAX_CHART_JSON_BYTES = 64 * 1024

Scalar = Union[str, int, float]


class _SpecBase(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


class _Titled(_SpecBase):
    title: str = Field(default="", max_length=MAX_TITLE)


class AnnotationSpec(_SpecBase):
    """趋势类图表标注：事件竖线、区间高亮或水平参考线。"""

    kind: Literal["event", "range", "reference"]
    label: str = Field(min_length=1, max_length=MAX_ANNOTATION_LABEL)
    x: Scalar | None = None
    x_end: Scalar | None = None
    y: float | None = None
    direction: Literal["up", "down", "neutral"] = "neutral"

    @field_validator("x", "x_end")
    @classmethod
    def _reject_bool_anchor(cls, value: Scalar | None):
        if isinstance(value, bool):
            raise ValueError("标注的 x/x_end 不能是布尔值")
        return value

    @model_validator(mode="after")
    def _check_kind_fields(self):
        if self.kind == "event":
            if self.x is None:
                raise ValueError("event 标注必须提供 x")
            if self.x_end is not None or self.y is not None:
                raise ValueError("event 标注不能提供 x_end 或 y")
        elif self.kind == "range":
            if self.x is None or self.x_end is None:
                raise ValueError("range 标注必须同时提供 x 与 x_end")
            if self.y is not None:
                raise ValueError("range 标注不能提供 y")
        else:
            if self.y is None:
                raise ValueError("reference 标注必须提供 y")
            if self.x is not None or self.x_end is not None:
                raise ValueError("reference 标注不能提供 x 或 x_end")
        return self


def _validate_annotation_anchors(x: list, annotations: list[AnnotationSpec]) -> None:
    """校验标注锚点落在 x 轴分类中，且区间顺序合法。"""
    for index, annotation in enumerate(annotations, 1):
        if annotation.kind == "event":
            if annotation.x not in x:
                raise ValueError(f"第 {index} 条标注的 x 不在 x 列表中：{annotation.x}")
        elif annotation.kind == "range":
            if annotation.x not in x:
                raise ValueError(f"第 {index} 条标注的 x 不在 x 列表中：{annotation.x}")
            if annotation.x_end not in x:
                raise ValueError(f"第 {index} 条标注的 x_end 不在 x 列表中：{annotation.x_end}")
            if x.index(annotation.x) > x.index(annotation.x_end):
                raise ValueError(f"第 {index} 条标注的 x 不能晚于 x_end")


class _Categorical(_Titled):
    x: list[Scalar] = Field(min_length=1, max_length=MAX_POINTS)
    x_axis_name: str = Field(default="", max_length=40)
    y_axis_name: str = Field(default="", max_length=40)

    @field_validator("x")
    @classmethod
    def _reject_bool_axis(cls, value: list[Scalar]) -> list[Scalar]:
        for item in value:
            if isinstance(item, bool):
                raise ValueError("x 轴取值不能是布尔值")
        return value


class _Annotated(_Categorical):
    """带事件/区间/参考线标注的分类轴图表基类。"""

    annotations: list[AnnotationSpec] = Field(default_factory=list, max_length=MAX_ANNOTATIONS)

    @model_validator(mode="after")
    def _check_annotations(self):
        _validate_annotation_anchors(self.x, self.annotations)
        return self


class Series(_SpecBase):
    name: str = Field(default="", max_length=MAX_LABEL)
    # 允许 null 表示缺失点（如首日涨跌幅），图表按空缺渲染；整组全空没有意义，直接拒绝
    data: list[float | None] = Field(min_length=1, max_length=MAX_POINTS)

    @field_validator("data")
    @classmethod
    def _require_numeric_value(cls, value: list[float | None]) -> list[float | None]:
        if all(item is None for item in value):
            raise ValueError("series.data 至少需要一个有效数字")
        return value


class LineSpec(_Annotated):
    type: Literal["line"]
    smooth: bool = False
    series: list[Series] = Field(min_length=1, max_length=MAX_SERIES)

    @model_validator(mode="after")
    def _check_lengths(self):
        for item in self.series:
            if len(item.data) != len(self.x):
                raise ValueError("series.data 长度必须与 x 一致")
        return self


class AreaSpec(_Annotated):
    type: Literal["area"]
    smooth: bool = False
    stack: bool = False
    series: list[Series] = Field(min_length=1, max_length=MAX_SERIES)

    @model_validator(mode="after")
    def _check_lengths(self):
        for item in self.series:
            if len(item.data) != len(self.x):
                raise ValueError("series.data 长度必须与 x 一致")
        return self


class BarSpec(_Annotated):
    type: Literal["bar"]
    horizontal: bool = False
    stack: bool = False
    series: list[Series] = Field(min_length=1, max_length=MAX_SERIES)

    @model_validator(mode="after")
    def _check_lengths(self):
        for item in self.series:
            if len(item.data) != len(self.x):
                raise ValueError("series.data 长度必须与 x 一致")
        return self


class ComboSeries(Series):
    type: Literal["bar", "line"] = "bar"
    y_axis_index: Literal[0, 1] = 0


class ComboSpec(_Annotated):
    type: Literal["combo"]
    smooth: bool = False
    secondary_y_axis_name: str = Field(default="", max_length=40)
    series: list[ComboSeries] = Field(min_length=1, max_length=MAX_SERIES)

    @model_validator(mode="after")
    def _check_lengths(self):
        for item in self.series:
            if len(item.data) != len(self.x):
                raise ValueError("series.data 长度必须与 x 一致")
        return self


class ScatterSeries(_SpecBase):
    name: str = Field(default="", max_length=MAX_LABEL)
    # 每个点支持 [x, y] 或 [x, y, size]（气泡图）
    data: list[list[float]] = Field(min_length=1, max_length=MAX_POINTS)

    @field_validator("data")
    @classmethod
    def _check_points(cls, value: list[list[float]]) -> list[list[float]]:
        for index, point in enumerate(value, 1):
            if len(point) not in (2, 3):
                raise ValueError(f"第 {index} 个散点必须是 [x, y] 或 [x, y, size]")
            if len(point) == 3 and point[2] <= 0:
                raise ValueError(f"第 {index} 个散点的 size 必须大于 0")
        return value


class ScatterSpec(_Titled):
    type: Literal["scatter"]
    x_axis_name: str = Field(default="", max_length=40)
    y_axis_name: str = Field(default="", max_length=40)
    series: list[ScatterSeries] = Field(min_length=1, max_length=MAX_SERIES)


class Item(_SpecBase):
    name: str = Field(min_length=1, max_length=MAX_LABEL)
    value: float = Field(ge=0)


class PieSpec(_Titled):
    type: Literal["pie"]
    donut: bool = False
    rose: bool = False
    items: list[Item] = Field(min_length=1, max_length=MAX_PIE_ITEMS)


class FunnelSpec(_Titled):
    type: Literal["funnel"]
    items: list[Item] = Field(min_length=1, max_length=MAX_PIE_ITEMS)


class Indicator(_SpecBase):
    name: str = Field(min_length=1, max_length=MAX_LABEL)
    max: float = Field(gt=0)


class RadarSeries(_SpecBase):
    name: str = Field(default="", max_length=MAX_LABEL)
    data: list[float] = Field(min_length=1, max_length=MAX_RADAR_INDICATORS)


class RadarSpec(_Titled):
    type: Literal["radar"]
    indicators: list[Indicator] = Field(min_length=1, max_length=MAX_RADAR_INDICATORS)
    series: list[RadarSeries] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def _check_lengths(self):
        for item in self.series:
            if len(item.data) != len(self.indicators):
                raise ValueError("radar series.data 长度必须与 indicators 一致")
        return self


class GaugeSpec(_Titled):
    type: Literal["gauge"]
    value: float
    min_value: float = 0
    max_value: float = 100
    unit: str = Field(default="", max_length=20)

    @model_validator(mode="after")
    def _check_range(self):
        if self.max_value <= self.min_value:
            raise ValueError("gauge max_value 必须大于 min_value")
        if not (self.min_value <= self.value <= self.max_value):
            raise ValueError("gauge value 必须在 min_value 与 max_value 之间")
        return self


class HeatPoint(_SpecBase):
    x: str = Field(min_length=1, max_length=40)
    y: str = Field(min_length=1, max_length=40)
    value: float


class HeatmapSpec(_Titled):
    type: Literal["heatmap"]
    x: list[str] = Field(min_length=1, max_length=50)
    y: list[str] = Field(min_length=1, max_length=40)
    points: list[HeatPoint] = Field(min_length=1, max_length=MAX_HEATMAP_POINTS)

    @model_validator(mode="after")
    def _check_points(self):
        xs, ys = set(self.x), set(self.y)
        for point in self.points:
            if point.x not in xs:
                raise ValueError(f"heatmap 点的 x 不在 x 列表中：{point.x}")
            if point.y not in ys:
                raise ValueError(f"heatmap 点的 y 不在 y 列表中：{point.y}")
        return self


class BoxSeries(_SpecBase):
    name: str = Field(default="", max_length=MAX_LABEL)
    data: list[list[float]] = Field(min_length=1, max_length=50)

    @field_validator("data")
    @classmethod
    def _check_box(cls, value: list[list[float]]) -> list[list[float]]:
        for index, row in enumerate(value, 1):
            if len(row) != 5:
                raise ValueError(f"箱线图第 {index} 项必须是 [min, q1, median, q3, max]")
            if not all(row[i] <= row[i + 1] for i in range(4)):
                raise ValueError(f"箱线图第 {index} 项必须按 min<=q1<=median<=q3<=max 排列")
        return value


class BoxplotSpec(_Titled):
    type: Literal["boxplot"]
    x: list[str] = Field(min_length=1, max_length=50)
    y_axis_name: str = Field(default="", max_length=40)
    series: list[BoxSeries] = Field(min_length=1, max_length=4)

    @model_validator(mode="after")
    def _check_lengths(self):
        for item in self.series:
            if len(item.data) != len(self.x):
                raise ValueError("boxplot series.data 长度必须与 x 一致")
        return self


class CandleSeries(_SpecBase):
    name: str = Field(default="", max_length=MAX_LABEL)
    # ECharts 蜡烛图顺序：[open, close, low, high]
    data: list[list[float]] = Field(min_length=1, max_length=100)

    @field_validator("data")
    @classmethod
    def _check_candles(cls, value: list[list[float]]) -> list[list[float]]:
        for index, row in enumerate(value, 1):
            if len(row) != 4:
                raise ValueError(f"K 线第 {index} 项必须是 [open, close, low, high]")
            open_, close, low, high = row
            if low > min(open_, close) or high < max(open_, close) or low > high:
                raise ValueError(f"K 线第 {index} 项需满足 low<=min(open,close) 且 high>=max(open,close)")
        return value


class CandlestickSpec(_Titled):
    type: Literal["candlestick"]
    x: list[str] = Field(min_length=1, max_length=100)
    y_axis_name: str = Field(default="", max_length=40)
    annotations: list[AnnotationSpec] = Field(default_factory=list, max_length=MAX_ANNOTATIONS)
    series: list[CandleSeries] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def _check_lengths(self):
        for item in self.series:
            if len(item.data) != len(self.x):
                raise ValueError("candlestick series.data 长度必须与 x 一致")
        _validate_annotation_anchors(self.x, self.annotations)
        return self


ChartSpec = Annotated[
    Union[
        LineSpec, AreaSpec, BarSpec, ComboSpec, PieSpec, ScatterSpec, RadarSpec,
        FunnelSpec, GaugeSpec, HeatmapSpec, BoxplotSpec, CandlestickSpec,
    ],
    Field(discriminator="type"),
]

ChartSpecAdapter: TypeAdapter = TypeAdapter(ChartSpec)
SUPPORTED_CHART_TYPES = (
    "line", "area", "bar", "combo", "pie", "scatter", "radar",
    "funnel", "gauge", "heatmap", "boxplot", "candlestick",
)


def validate_chart_spec(value: object) -> BaseModel:
    """校验并返回对应类型的 Pydantic 模型；失败抛 ValidationError。"""
    return ChartSpecAdapter.validate_python(value)


def format_validation_error(exc: ValidationError) -> str:
    """把 Pydantic 错误压缩成模型可读的简短提示。"""
    parts: list[str] = []
    for item in exc.errors()[:5]:
        loc = ".".join(str(part) for part in (item.get("loc") or ()) if part != "spec")
        message = str(item.get("msg") or "参数不合法")
        parts.append(f"{loc}: {message}" if loc else message)
    return "；".join(parts) or "图表参数不合法"


def chart_spec_to_dict(spec: BaseModel) -> dict:
    """统一序列化：去掉 None 与空字符串以外的冗余字段，保证落库/SSE 稳定。"""
    return spec.model_dump(mode="json", exclude_none=True)
