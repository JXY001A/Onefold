/** 图表业务协议：与后端 backend/app/services/charts/spec.py 保持字段一致。 */

export type ChartType =
  | "line"
  | "area"
  | "bar"
  | "combo"
  | "pie"
  | "scatter"
  | "radar"
  | "funnel"
  | "gauge"
  | "heatmap"
  | "boxplot"
  | "candlestick";

export const CHART_TYPE_LABEL: Record<ChartType, string> = {
  line: "折线图",
  area: "面积图",
  bar: "柱状图",
  combo: "柱线组合图",
  pie: "饼图",
  scatter: "散点图",
  radar: "雷达图",
  funnel: "漏斗图",
  gauge: "仪表盘",
  heatmap: "热力图",
  boxplot: "箱线图",
  candlestick: "K线图",
};

/** 数值系列允许 null 表示缺失点（如首日涨跌幅），与后端 ChartSpec 保持一致 */
export type ChartSeries = { name: string; data: (number | null)[] };
export type ComboSeries = ChartSeries & { type: "bar" | "line"; y_axis_index: 0 | 1 };
export type ScatterSeries = { name: string; data: number[][] };
export type PieItem = { name: string; value: number };

export type ChartAnnotation = {
  kind: "event" | "range" | "reference";
  label: string;
  direction: "up" | "down" | "neutral";
  x?: string | number;
  x_end?: string | number;
  y?: number;
};

export type LineChartSpec = {
  type: "line";
  title: string;
  x: (string | number)[];
  x_axis_name: string;
  y_axis_name: string;
  smooth: boolean;
  series: ChartSeries[];
  annotations: ChartAnnotation[];
};

export type AreaChartSpec = Omit<LineChartSpec, "type" | "smooth"> & {
  type: "area";
  smooth: boolean;
  stack: boolean;
};

export type BarChartSpec = Omit<LineChartSpec, "type" | "smooth"> & {
  type: "bar";
  horizontal: boolean;
  stack: boolean;
};

export type ComboChartSpec = {
  type: "combo";
  title: string;
  x: (string | number)[];
  x_axis_name: string;
  y_axis_name: string;
  secondary_y_axis_name: string;
  smooth: boolean;
  series: ComboSeries[];
  annotations: ChartAnnotation[];
};

export type PieChartSpec = {
  type: "pie";
  title: string;
  donut: boolean;
  rose: boolean;
  items: PieItem[];
};

export type FunnelChartSpec = {
  type: "funnel";
  title: string;
  items: PieItem[];
};

export type ScatterChartSpec = {
  type: "scatter";
  title: string;
  x_axis_name: string;
  y_axis_name: string;
  series: ScatterSeries[];
};

export type RadarChartSpec = {
  type: "radar";
  title: string;
  indicators: { name: string; max: number }[];
  series: { name: string; data: number[] }[];
};

export type GaugeChartSpec = {
  type: "gauge";
  title: string;
  value: number;
  min_value: number;
  max_value: number;
  unit: string;
};

export type HeatmapChartSpec = {
  type: "heatmap";
  title: string;
  x: string[];
  y: string[];
  points: { x: string; y: string; value: number }[];
};

export type BoxplotChartSpec = {
  type: "boxplot";
  title: string;
  x: string[];
  y_axis_name: string;
  series: { name: string; data: number[][] }[];
};

export type CandlestickChartSpec = {
  type: "candlestick";
  title: string;
  x: string[];
  y_axis_name: string;
  series: { name: string; data: number[][] }[];
  annotations: ChartAnnotation[];
};

export type ChartSpec =
  | LineChartSpec
  | AreaChartSpec
  | BarChartSpec
  | ComboChartSpec
  | PieChartSpec
  | FunnelChartSpec
  | ScatterChartSpec
  | RadarChartSpec
  | GaugeChartSpec
  | HeatmapChartSpec
  | BoxplotChartSpec
  | CandlestickChartSpec;

const SUPPORTED_TYPES = new Set<string>(Object.keys(CHART_TYPE_LABEL));

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nums(value: unknown, min = 1, max = 200): number[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > max) return null;
  const out: number[] = [];
  for (const item of value) {
    const n = num(item);
    if (n === null) return null;
    out.push(n);
  }
  return out;
}

/** 数值系列解析：允许 null 缺失点，但整组全空没有意义，至少需保留一个有效数字。 */
function nullableNums(value: unknown, min = 1, max = 200): (number | null)[] | null {
  if (!Array.isArray(value) || value.length < min || value.length > max) return null;
  const out: (number | null)[] = [];
  let hasNumber = false;
  for (const item of value) {
    if (item === null) {
      out.push(null);
      continue;
    }
    const n = num(item);
    if (n === null) return null;
    hasNumber = true;
    out.push(n);
  }
  return hasNumber ? out : null;
}

function scalarAxis(value: unknown): (string | number)[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) return null;
  const out: (string | number)[] = [];
  for (const item of value) {
    if (typeof item === "string" || (typeof item === "number" && Number.isFinite(item))) out.push(item);
    else return null;
  }
  return out;
}

function stringList(value: unknown, max = 50): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > max) return null;
  if (!value.every((item) => typeof item === "string" && item.trim())) return null;
  return value.map((item) => String(item).trim());
}

function finiteMatrix(value: unknown, width: number, maxRows = 200): number[][] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > maxRows) return null;
  const rows: number[][] = [];
  for (const row of value) {
    const parsed = nums(row, width, width);
    if (!parsed) return null;
    rows.push(parsed);
  }
  return rows;
}

export type ChartSpecParseResult =
  | { ok: true; spec: ChartSpec }
  | { ok: false; error: string };

/** 图表结构错误：携带可读原因，供错误卡片展示并回传给模型重试。 */
class ChartSpecError extends Error {}

function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ChartSpecError(message);
}

/** 前端防御性解析：后端已做 Pydantic 校验，这里避免历史/编辑后的坏数据导致渲染崩溃，并返回具体错误。 */
export function validateChartSpec(raw: unknown): ChartSpecParseResult {
  try {
    return { ok: true, spec: parseChartSpecOrThrow(raw) };
  } catch (exc) {
    return {
      ok: false,
      error: exc instanceof Error ? exc.message.slice(0, 300) : "图表数据格式异常",
    };
  }
}

function parseChartSpecOrThrow(raw: unknown): ChartSpec {
  ensure(isRecord(raw), "图表数据必须是 JSON 对象");
  const type = str(raw.type);
  ensure(SUPPORTED_TYPES.has(type), `不支持的图表类型：${type || "缺失"}`);
  const title = str(raw.title).slice(0, 80);

  const plainSeries = (): ChartSeries[] => {
    ensure(
      Array.isArray(raw.series) && raw.series.length >= 1 && raw.series.length <= 6,
      "series 必须是 1-6 项的数组",
    );
    return raw.series.map((item, index) => {
      ensure(isRecord(item), `series[${index}] 必须是对象`);
      const data = nullableNums(item.data, 1, 200);
      ensure(
        data,
        `series[${index}].data 必须是 1-200 项的数字数组，缺失点可用 null，且至少保留一个有效数字`,
      );
      return { name: str(item.name).slice(0, 60), data };
    });
  };

  const ensureSeriesLength = (list: ChartSeries[], xLength: number) => {
    list.forEach((item, index) => {
      ensure(item.data.length === xLength, `series[${index}].data 长度必须与 x 一致`);
    });
  };

  const items = (): PieItem[] => {
    ensure(
      Array.isArray(raw.items) && raw.items.length >= 1 && raw.items.length <= 12,
      "items 必须是 1-12 项的数组",
    );
    return raw.items.map((item, index) => {
      ensure(isRecord(item), `items[${index}] 必须是对象`);
      const name = str(item.name).slice(0, 60);
      const value = num(item.value);
      ensure(name, `items[${index}].name 不能为空`);
      ensure(value !== null && value >= 0, `items[${index}].value 必须是非负数字`);
      return { name, value };
    });
  };

  const categorical = () => {
    ensure(
      Array.isArray(raw.x) && raw.x.length >= 1 && raw.x.length <= 200,
      "x 必须是 1-200 项的数组",
    );
    const x = scalarAxis(raw.x);
    ensure(x, "x 只能包含字符串或有效数字");
    return { x, x_axis_name: str(raw.x_axis_name).slice(0, 40), y_axis_name: str(raw.y_axis_name).slice(0, 40) };
  };

  // 标注解析：校验锚点存在性与区间顺序，字段结构与后端 AnnotationSpec 一致
  const parseAnnotations = (axis: (string | number)[]): ChartAnnotation[] => {
    if (raw.annotations === undefined || raw.annotations === null) return [];
    ensure(Array.isArray(raw.annotations), "annotations 必须是数组");
    ensure(raw.annotations.length <= 8, "annotations 最多 8 条");
    return raw.annotations.map((entry, index) => {
      ensure(isRecord(entry), `annotations[${index}] 必须是对象`);
      const kind = entry.kind;
      ensure(
        kind === "event" || kind === "range" || kind === "reference",
        `annotations[${index}].kind 必须是 event、range 或 reference`,
      );
      const label = str(entry.label).slice(0, 120);
      ensure(label, `annotations[${index}].label 不能为空`);
      const direction = entry.direction === undefined || entry.direction === null ? "neutral" : entry.direction;
      ensure(
        direction === "up" || direction === "down" || direction === "neutral",
        `annotations[${index}].direction 只能是 up/down/neutral`,
      );
      const anchor = (value: unknown, field: string): string | number => {
        const valid = typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
        ensure(valid, `annotations[${index}].${field} 必须是字符串或有效数字`);
        const xValue = value as string | number;
        ensure(
          axis.some((item) => item === xValue),
          `annotations[${index}].${field} 不在 x 列表中：${xValue}`,
        );
        return xValue;
      };
      if (kind === "event") {
        ensure(entry.x_end == null && entry.y == null, `annotations[${index}] event 不能提供 x_end 或 y`);
        return { kind, label, direction, x: anchor(entry.x, "x") };
      }
      if (kind === "range") {
        ensure(entry.y == null, `annotations[${index}] range 不能提供 y`);
        const x = anchor(entry.x, "x");
        const xEnd = anchor(entry.x_end, "x_end");
        ensure(axis.indexOf(x) <= axis.indexOf(xEnd), `annotations[${index}] 的 x 不能晚于 x_end`);
        return { kind, label, direction, x, x_end: xEnd };
      }
      ensure(entry.x == null && entry.x_end == null, `annotations[${index}] reference 不能提供 x 或 x_end`);
      const y = num(entry.y);
      ensure(y !== null, `annotations[${index}].y 必须是有效数字`);
      return { kind, label, direction, y };
    });
  };

  switch (type as ChartType) {
    case "line": {
      const base = categorical();
      const list = plainSeries();
      ensureSeriesLength(list, base.x.length);
      return {
        type: "line",
        title,
        ...base,
        smooth: raw.smooth === true,
        series: list,
        annotations: parseAnnotations(base.x),
      };
    }
    case "area": {
      const base = categorical();
      const list = plainSeries();
      ensureSeriesLength(list, base.x.length);
      return {
        type: "area",
        title,
        ...base,
        smooth: raw.smooth === true,
        stack: raw.stack === true,
        series: list,
        annotations: parseAnnotations(base.x),
      };
    }
    case "bar": {
      const base = categorical();
      const list = plainSeries();
      ensureSeriesLength(list, base.x.length);
      return {
        type: "bar",
        title,
        ...base,
        horizontal: raw.horizontal === true,
        stack: raw.stack === true,
        series: list,
        annotations: parseAnnotations(base.x),
      };
    }
    case "combo": {
      const base = categorical();
      ensure(
        Array.isArray(raw.series) && raw.series.length >= 1 && raw.series.length <= 6,
        "series 必须是 1-6 项的数组",
      );
      const list: ComboSeries[] = raw.series.map((item, index) => {
        ensure(isRecord(item), `series[${index}] 必须是对象`);
        const data = nullableNums(item.data, 1, 200);
        ensure(
          data,
          `series[${index}].data 必须是 1-200 项的数字数组，缺失点可用 null，且至少保留一个有效数字`,
        );
        ensure(item.type === "line" || item.type === "bar", `series[${index}].type 必须是 bar 或 line`);
        const axis = item.y_axis_index === undefined || item.y_axis_index === 0
          ? 0
          : item.y_axis_index === 1
            ? 1
            : null;
        ensure(axis !== null, `series[${index}].y_axis_index 只能是 0 或 1`);
        return { name: str(item.name).slice(0, 60), type: item.type, data, y_axis_index: axis };
      });
      ensureSeriesLength(list, base.x.length);
      return {
        type: "combo",
        title,
        ...base,
        secondary_y_axis_name: str(raw.secondary_y_axis_name).slice(0, 40),
        smooth: raw.smooth === true,
        series: list,
        annotations: parseAnnotations(base.x),
      };
    }
    case "pie": {
      const list = items();
      return { type: "pie", title, donut: raw.donut === true, rose: raw.rose === true, items: list };
    }
    case "funnel": {
      const list = items();
      return { type: "funnel", title, items: list };
    }
    case "scatter": {
      ensure(
        Array.isArray(raw.series) && raw.series.length >= 1 && raw.series.length <= 6,
        "series 必须是 1-6 项的数组",
      );
      const list: ScatterSeries[] = raw.series.map((item, index) => {
        ensure(isRecord(item), `series[${index}] 必须是对象`);
        ensure(
          Array.isArray(item.data) && item.data.length >= 1 && item.data.length <= 200,
          `series[${index}].data 必须是 1-200 个点的数组`,
        );
        const points: number[][] = item.data.map((point, pointIndex) => {
          ensure(
            Array.isArray(point) && (point.length === 2 || point.length === 3),
            `series[${index}].data[${pointIndex}] 必须是 [x, y] 或 [x, y, size]`,
          );
          const parsed = point.map((value) => num(value));
          ensure(
            parsed.every((value) => value !== null),
            `series[${index}].data[${pointIndex}] 坐标必须是有效数字`,
          );
          ensure(
            parsed.length !== 3 || (parsed[2] as number) > 0,
            `series[${index}].data[${pointIndex}] 的 size 必须大于 0`,
          );
          return parsed as number[];
        });
        return { name: str(item.name).slice(0, 60), data: points };
      });
      return {
        type: "scatter",
        title,
        x_axis_name: str(raw.x_axis_name).slice(0, 40),
        y_axis_name: str(raw.y_axis_name).slice(0, 40),
        series: list,
      };
    }
    case "radar": {
      ensure(
        Array.isArray(raw.indicators) && raw.indicators.length >= 1 && raw.indicators.length <= 8,
        "indicators 必须是 1-8 项的数组",
      );
      const indicators = raw.indicators.map((item, index) => {
        ensure(isRecord(item), `indicators[${index}] 必须是对象`);
        const name = str(item.name).slice(0, 60);
        const max = num(item.max);
        ensure(name, `indicators[${index}].name 不能为空`);
        ensure(max !== null && max > 0, `indicators[${index}].max 必须大于 0`);
        return { name, max };
      });
      ensure(
        Array.isArray(raw.series) && raw.series.length >= 1 && raw.series.length <= 3,
        "series 必须是 1-3 项的数组",
      );
      const series = raw.series.map((item, index) => {
        ensure(isRecord(item), `series[${index}] 必须是对象`);
        const data = nums(item.data, indicators.length, indicators.length);
        ensure(data, `series[${index}].data 必须是与 indicators 等长的数字数组`);
        return { name: str(item.name).slice(0, 60), data };
      });
      return { type: "radar", title, indicators, series };
    }
    case "gauge": {
      const value = num(raw.value);
      const min = raw.min_value === undefined ? 0 : num(raw.min_value);
      const max = raw.max_value === undefined ? 100 : num(raw.max_value);
      ensure(value !== null, "value 必须是有效数字");
      ensure(min !== null && max !== null && max > min, "max_value 必须大于 min_value");
      ensure(value >= min && value <= max, "value 必须在 min_value 与 max_value 之间");
      return { type: "gauge", title, value, min_value: min, max_value: max, unit: str(raw.unit).slice(0, 20) };
    }
    case "heatmap": {
      const x = stringList(raw.x, 50);
      const y = stringList(raw.y, 40);
      ensure(x && y, "heatmap 的 x/y 必须是 1-50 项非空字符串数组");
      ensure(
        Array.isArray(raw.points) && raw.points.length >= 1 && raw.points.length <= 500,
        "points 必须是 1-500 项的数组",
      );
      const xSet = new Set(x);
      const ySet = new Set(y);
      const points: HeatmapChartSpec["points"] = raw.points.map((item, index) => {
        ensure(isRecord(item), `points[${index}] 必须是对象`);
        const px = str(item.x);
        const py = str(item.y);
        const value = num(item.value);
        ensure(xSet.has(px), `points[${index}].x 不在 x 列表中：${px}`);
        ensure(ySet.has(py), `points[${index}].y 不在 y 列表中：${py}`);
        ensure(value !== null, `points[${index}].value 必须是有效数字`);
        return { x: px, y: py, value };
      });
      return { type: "heatmap", title, x, y, points };
    }
    case "boxplot": {
      const x = stringList(raw.x, 50);
      ensure(x, "x 必须是 1-50 项非空字符串数组");
      ensure(
        Array.isArray(raw.series) && raw.series.length >= 1 && raw.series.length <= 4,
        "series 必须是 1-4 项的数组",
      );
      const series = raw.series.map((item, index) => {
        ensure(isRecord(item), `series[${index}] 必须是对象`);
        const data = finiteMatrix(item.data, 5, 50);
        ensure(data, `series[${index}].data 每项必须是 [min, q1, median, q3, max] 五数`);
        ensure(data.length === x.length, `series[${index}].data 长度必须与 x 一致`);
        ensure(
          !data.some((row) => row.some((v, i) => i > 0 && v < row[i - 1])),
          `series[${index}].data 必须按 min<=q1<=median<=q3<=max 排列`,
        );
        return { name: str(item.name).slice(0, 60), data };
      });
      return { type: "boxplot", title, x, y_axis_name: str(raw.y_axis_name).slice(0, 40), series };
    }
    case "candlestick": {
      const x = stringList(raw.x, 100);
      ensure(x, "x 必须是 1-100 项非空字符串数组");
      ensure(
        Array.isArray(raw.series) && raw.series.length >= 1 && raw.series.length <= 3,
        "series 必须是 1-3 项的数组",
      );
      const series = raw.series.map((item, index) => {
        ensure(isRecord(item), `series[${index}] 必须是对象`);
        const data = finiteMatrix(item.data, 4, 100);
        ensure(data, `series[${index}].data 每项必须是 [open, close, low, high]`);
        ensure(data.length === x.length, `series[${index}].data 长度必须与 x 一致`);
        ensure(
          !data.some(([open, close, low, high]) => low > Math.min(open, close) || high < Math.max(open, close)),
          `series[${index}].data 需满足 low<=min(open,close) 且 high>=max(open,close)`,
        );
        return { name: str(item.name).slice(0, 60), data };
      });
      return {
        type: "candlestick",
        title,
        x,
        y_axis_name: str(raw.y_axis_name).slice(0, 40),
        series,
        annotations: parseAnnotations(x),
      };
    }
    default:
      throw new ChartSpecError(`不支持的图表类型：${type}`);
  }
}

/** 兼容旧调用：校验失败返回 null；需要错误明细时使用 validateChartSpec。 */
export function parseChartSpec(raw: unknown): ChartSpec | null {
  const result = validateChartSpec(raw);
  return result.ok ? result.spec : null;
}

export function validateChartSpecJson(source: string): ChartSpecParseResult {
  if (!source || source.length > 64 * 1024) {
    return { ok: false, error: "图表数据为空或超过 64KB 限制" };
  }
  try {
    return validateChartSpec(JSON.parse(source));
  } catch {
    return { ok: false, error: "图表数据不是合法 JSON" };
  }
}

export function parseChartSpecJson(source: string): ChartSpec | null {
  const result = validateChartSpecJson(source);
  return result.ok ? result.spec : null;
}

const CHART_MARKER_RE = /\[\[chart:([A-Za-z0-9_-]+)\]\]/g;

/** 把正文按 [[chart:id]] 占位符拆成 Markdown 片段与图表片段。 */
export function splitChartPlaceholders(
  content: string,
): Array<{ kind: "markdown"; content: string } | { kind: "chart"; chartId: string }> {
  const out: Array<{ kind: "markdown"; content: string } | { kind: "chart"; chartId: string }> = [];
  let last = 0;
  for (const match of content.matchAll(CHART_MARKER_RE)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ kind: "markdown", content: content.slice(last, index) });
    out.push({ kind: "chart", chartId: match[1] });
    last = index + match[0].length;
  }
  if (last < content.length) out.push({ kind: "markdown", content: content.slice(last) });
  return out;
}

export function referencedChartIds(content: string): Set<string> {
  const ids = new Set<string>();
  for (const match of content.matchAll(CHART_MARKER_RE)) ids.add(match[1]);
  return ids;
}
