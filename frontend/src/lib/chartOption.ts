import type { EChartsOption } from "echarts";
import type { ChartAnnotation, ChartSpec } from "./chartSpec";

type ChartTheme = "light" | "dark";

type ThemePalette = {
  text: string;
  muted: string;
  axis: string;
  split: string;
  tooltipBg: string;
  tooltipBorder: string;
  surface: string;
  colors: string[];
};

const THEMES: Record<ChartTheme, ThemePalette> = {
  light: {
    text: "#171D2B",
    muted: "#606D83",
    axis: "#CBD3DF",
    split: "#EEF1F6",
    tooltipBg: "#FFFFFF",
    tooltipBorder: "#E3E8F0",
    surface: "#FFFFFF",
    colors: ["#4F5BD5", "#15A397", "#D59738", "#BF3F4C", "#7250AD", "#4485DC", "#1C785E", "#8866D8"],
  },
  dark: {
    text: "#F1F5FF",
    muted: "#A3AEC4",
    axis: "#2C3A55",
    split: "#1E2C47",
    tooltipBg: "#111A2B",
    tooltipBorder: "#243556",
    surface: "#111A2B",
    colors: ["#668FFF", "#62D6E8", "#E5B869", "#F87171", "#A99BFF", "#6EB4FF", "#62D6B0", "#F58BAE"],
  },
};

function commonBase(spec: ChartSpec, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  return {
    color: p.colors,
    backgroundColor: "transparent",
    animationDuration: 420,
    animationDurationUpdate: 260,
    textStyle: { fontFamily: '"Inter", "Noto Sans SC", sans-serif', color: p.text, fontSize: 12 },
    aria: { enabled: true },
    title: spec.title
      ? {
          text: spec.title,
          left: 8,
          top: 4,
          textStyle: { fontSize: 14, fontWeight: 600, color: p.text },
        }
      : undefined,
  };
}

function tooltipStyle(theme: ChartTheme, trigger: "axis" | "item"): Record<string, unknown> {
  const p = THEMES[theme];
  return {
    trigger,
    confine: true,
    backgroundColor: p.tooltipBg,
    borderColor: p.tooltipBorder,
    borderWidth: 1,
    textStyle: { color: p.text, fontSize: 12 },
    extraCssText: "box-shadow: 0 8px 24px rgba(0,0,0,0.18); border-radius: 8px;",
  };
}

function legendOption(theme: ChartTheme, visible: boolean, top = 30): Record<string, unknown> {
  const p = THEMES[theme];
  return {
    show: visible,
    type: "scroll",
    top,
    left: "center",
    itemWidth: 12,
    itemHeight: 8,
    textStyle: { color: p.muted, fontSize: 11 },
    pageTextStyle: { color: p.muted },
  };
}

function axisStyle(theme: ChartTheme) {
  const p = THEMES[theme];
  return {
    axisLine: { lineStyle: { color: p.axis } },
    axisTick: { show: false },
    axisLabel: { color: p.muted, fontSize: 11 },
    splitLine: { lineStyle: { color: p.split } },
    nameTextStyle: { color: p.muted, fontSize: 11 },
  };
}

/** 主题色转半透明，用于标注区间背景 */
function hexToRgba(hex: string, alpha: number): string {
  const raw = hex.replace("#", "");
  if (raw.length !== 6) return hex;
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 标注颜色：上涨/下跌复用 K 线涨跌配色，中性使用主色 */
function annotationColor(theme: ChartTheme, direction: ChartAnnotation["direction"]): string {
  const p = THEMES[theme];
  if (direction === "up") return p.colors[1];
  if (direction === "down") return p.colors[3];
  return p.colors[0];
}

/** 截断过长的图上标签，完整事件说明应写在正文或模型控制标签长度 */
function shortAnnotationLabel(label: string, max = 22): string {
  const text = label.trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

type MarkerCoord = [string | number, number | string] | null;

/** 把 ChartSpec.annotations 转成 ECharts markLine / markArea / markPoint，直接展示在图上 */
function buildAnnotationMarks(
  annotations: ChartAnnotation[],
  theme: ChartTheme,
  axes: { category: "xAxis" | "yAxis"; value: "xAxis" | "yAxis" },
  resolveEventCoord: (annotation: ChartAnnotation) => MarkerCoord,
): {
  markLine?: Record<string, unknown>;
  markArea?: Record<string, unknown>;
  markPoint?: Record<string, unknown>;
} {
  const p = THEMES[theme];
  const lines: Record<string, unknown>[] = [];
  const areas: unknown[] = [];
  const points: Record<string, unknown>[] = [];
  let eventNo = 0;
  const labelShadow = theme === "dark" ? "rgba(0,0,0,0.35)" : "rgba(16,24,40,0.10)";
  for (const annotation of annotations) {
    const color = annotationColor(theme, annotation.direction);
    if (annotation.kind === "event" && annotation.x !== undefined) {
      eventNo += 1;
      // 事件竖线保持低对比，不挂旋转文字；文案通过数据点旁的胶囊标签横向展示
      lines.push({
        [axes.category]: annotation.x,
        lineStyle: { color: hexToRgba(color, 0.34), type: "dashed", width: 1 },
      });
      const coord = resolveEventCoord(annotation);
      if (coord) {
        points.push({
          coord,
          symbol: "circle",
          symbolSize: 8,
          itemStyle: { color, borderColor: p.surface, borderWidth: 2 },
          label: {
            show: true,
            // 相邻事件上下交错，减少标签相互遮挡
            position: eventNo % 2 === 1 ? "top" : "bottom",
            distance: 8,
            formatter: shortAnnotationLabel(annotation.label),
            color: p.text,
            fontSize: 11,
            fontWeight: 500,
            backgroundColor: p.surface,
            borderColor: hexToRgba(color, 0.45),
            borderWidth: 1,
            borderRadius: 8,
            padding: [3, 7],
            shadowBlur: 8,
            shadowColor: labelShadow,
          },
        });
      }
      continue;
    }
    if (annotation.kind === "reference" && annotation.y !== undefined) {
      lines.push({
        [axes.value]: annotation.y,
        lineStyle: { color: hexToRgba(color, 0.6), type: "dashed", width: 1.2 },
        label: {
          show: true,
          position: "insideEndTop",
          formatter: shortAnnotationLabel(annotation.label),
          color: p.text,
          fontSize: 11,
          fontWeight: 500,
          backgroundColor: p.surface,
          borderColor: hexToRgba(color, 0.4),
          borderWidth: 1,
          borderRadius: 8,
          padding: [3, 7],
          shadowBlur: 8,
          shadowColor: labelShadow,
        },
      });
      continue;
    }
    if (annotation.kind === "range" && annotation.x !== undefined && annotation.x_end !== undefined) {
      areas.push([
        {
          [axes.category]: annotation.x,
          name: annotation.label,
          itemStyle: {
            color: hexToRgba(color, 0.055),
            borderColor: hexToRgba(color, 0.22),
            borderWidth: 1,
            borderType: "dashed",
          },
          label: {
            show: true,
            position: "insideTop",
            offset: [0, 8],
            formatter: shortAnnotationLabel(annotation.label),
            color: p.text,
            fontSize: 11,
            fontWeight: 500,
            backgroundColor: p.surface,
            borderColor: hexToRgba(color, 0.35),
            borderWidth: 1,
            borderRadius: 8,
            padding: [3, 7],
            shadowBlur: 8,
            shadowColor: labelShadow,
          },
        },
        { [axes.category]: annotation.x_end },
      ]);
    }
  }
  const marks: {
    markLine?: Record<string, unknown>;
    markArea?: Record<string, unknown>;
    markPoint?: Record<string, unknown>;
  } = {};
  if (lines.length) {
    marks.markLine = { silent: true, symbol: ["none", "none"], animation: false, data: lines };
  }
  if (areas.length) {
    marks.markArea = { silent: true, animation: false, data: areas };
  }
  if (points.length) {
    marks.markPoint = { silent: true, animation: false, data: points };
  }
  return marks;
}

function buildCartesian(
  spec: Extract<ChartSpec, { type: "line" | "area" | "bar" | "combo" }>,
  theme: ChartTheme,
): Record<string, unknown> {
  const p = THEMES[theme];
  const horizontal = spec.type === "bar" && spec.horizontal;
  const points = spec.x.length;
  const seriesCount = spec.series.length;
  const hasSecondary =
    spec.type === "combo" && spec.series.some((item) => "y_axis_index" in item && item.y_axis_index === 1);
  const bottom = points > 12 ? 64 : 36;
  const categoryAxis = {
    type: "category",
    data: spec.x,
    name: spec.x_axis_name || undefined,
    nameLocation: "middle",
    nameGap: 28,
    boundaryGap: spec.type === "bar" || spec.type === "combo" ? true : false,
    ...axisStyle(theme),
  };
  const valueBase = { type: "value", scale: spec.type === "line" || spec.type === "area", ...axisStyle(theme) };
  const yAxes = hasSecondary
    ? [
        { ...valueBase, name: spec.y_axis_name || undefined },
        {
          ...valueBase,
          name: (spec as Extract<ChartSpec, { type: "combo" }>).secondary_y_axis_name || undefined,
          splitLine: { show: false },
        },
      ]
    : [{ ...valueBase, name: spec.y_axis_name || undefined }];

  const annotationMarks = buildAnnotationMarks(
    spec.annotations,
    theme,
    { category: horizontal ? "yAxis" : "xAxis", value: horizontal ? "xAxis" : "yAxis" },
    (annotation) => {
      const xIndex = spec.x.indexOf(annotation.x as string | number);
      if (xIndex < 0) return null;
      // 取第一个在该 x 有有效数值的系列，作为事件圆点的纵/横坐标锚点
      for (const item of spec.series) {
        const value = item.data[xIndex];
        if (typeof value === "number" && Number.isFinite(value)) {
          return horizontal ? [value, annotation.x as string | number] : [annotation.x as string | number, value];
        }
      }
      return null;
    },
  );
  const series = spec.series.map((item, index) => {
    const name = item.name || `系列 ${index + 1}`;
    const marks = index === 0 ? annotationMarks : {};
    if (spec.type === "combo") {
      const combo = item as typeof spec.series[number] & { type?: "bar" | "line"; y_axis_index?: number };
      return {
        name,
        type: combo.type === "line" ? "line" : "bar",
        data: item.data,
        yAxisIndex: combo.y_axis_index === 1 ? 1 : 0,
        // 组合图的平滑只作用于折线系列，跟随顶层 smooth 开关
        smooth: combo.type === "line" ? spec.smooth : false,
        symbolSize: 5,
        barMaxWidth: 28,
        itemStyle: combo.type === "bar" ? { borderRadius: [3, 3, 0, 0] } : undefined,
        ...marks,
      };
    }
    if (spec.type === "line" || spec.type === "area") {
      return {
        name,
        type: "line",
        data: item.data,
        smooth: spec.smooth,
        stack: spec.type === "area" && spec.stack ? "total" : undefined,
        symbol: "circle",
        symbolSize: 5,
        lineStyle: { width: 2 },
        areaStyle: spec.type === "area" ? { opacity: 0.16 } : undefined,
        ...marks,
      };
    }
    return {
      name,
      type: "bar",
      data: item.data,
      stack: spec.stack ? "total" : undefined,
      barMaxWidth: 34,
      itemStyle: { borderRadius: horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0] },
      ...marks,
    };
  });

  const dataZoom =
    points > 12
      ? [
          { type: "inside", throttle: 50 },
          {
            type: "slider",
            height: 14,
            bottom: 4,
            borderColor: p.axis,
            fillerColor: theme === "dark" ? "rgba(102,143,255,0.2)" : "rgba(79,91,213,0.16)",
            handleStyle: { color: p.colors[0] },
            textStyle: { color: p.muted, fontSize: 10 },
          },
        ]
      : undefined;

  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "axis"),
    legend: legendOption(theme, seriesCount > 1, spec.title ? 26 : 8),
    grid: { left: 24, right: 28, top: spec.title ? 76 : 52, bottom, containLabel: true },
    xAxis: horizontal ? yAxes : categoryAxis,
    yAxis: horizontal ? categoryAxis : yAxes,
    dataZoom,
    series,
  };
}

function buildPie(spec: Extract<ChartSpec, { type: "pie" }>, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "item"),
    legend: legendOption(theme, true, spec.title ? 28 : 8),
    series: [
      {
        type: "pie",
        radius: spec.donut ? ["42%", "68%"] : ["0%", "66%"],
        center: ["50%", "52%"],
        roseType: spec.rose ? "radius" : undefined,
        avoidLabelOverlap: true,
        itemStyle: { borderColor: p.surface, borderWidth: 2, borderRadius: 3 },
        label: { color: p.muted, fontSize: 11, formatter: "{b}: {d}%" },
        data: spec.items,
      },
    ],
  };
}

function buildFunnel(spec: Extract<ChartSpec, { type: "funnel" }>, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "item"),
    series: [
      {
        type: "funnel",
        left: "8%",
        right: "8%",
        top: spec.title ? 48 : 20,
        bottom: 16,
        sort: "descending",
        gap: 2,
        label: { show: true, position: "inside", color: p.text, fontSize: 11, formatter: "{b}: {c}" },
        itemStyle: { borderColor: p.surface, borderWidth: 1 },
        data: spec.items,
      },
    ],
  };
}

function buildScatter(spec: Extract<ChartSpec, { type: "scatter" }>, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "item"),
    legend: legendOption(theme, spec.series.length > 1, spec.title ? 26 : 8),
    grid: { left: 24, right: 28, top: spec.title ? 76 : 52, bottom: 40, containLabel: true },
    xAxis: { type: "value", name: spec.x_axis_name || undefined, scale: true, ...axisStyle(theme) },
    yAxis: { type: "value", name: spec.y_axis_name || undefined, scale: true, ...axisStyle(theme) },
    series: spec.series.map((item, index) => ({
      name: item.name || `系列 ${index + 1}`,
      type: "scatter",
      data: item.data,
      symbolSize: (value: number[]) => (value.length > 2 ? Math.max(6, Math.min(40, value[2])) : 9),
      itemStyle: { opacity: 0.82, color: p.colors[index % p.colors.length] },
    })),
  };
}

function buildRadar(spec: Extract<ChartSpec, { type: "radar" }>, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "item"),
    legend: legendOption(theme, spec.series.length > 1, spec.title ? 26 : 8),
    radar: {
      center: ["50%", "56%"],
      radius: "64%",
      indicator: spec.indicators,
      axisName: { color: p.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: p.split } },
      splitArea: { areaStyle: { color: theme === "dark" ? ["rgba(255,255,255,0.02)", "rgba(255,255,255,0.04)"] : ["#FFFFFF", "#F8FAFD"] } },
      axisLine: { lineStyle: { color: p.axis } },
    },
    series: [
      {
        type: "radar",
        symbolSize: 4,
        areaStyle: { opacity: 0.16 },
        data: spec.series.map((item) => ({ name: item.name || "系列", value: item.data })),
      },
    ],
  };
}

function buildGauge(spec: Extract<ChartSpec, { type: "gauge" }>, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  const unit = spec.unit || "";
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "item"),
    series: [
      {
        type: "gauge",
        min: spec.min_value,
        max: spec.max_value,
        center: ["50%", "58%"],
        radius: "78%",
        progress: { show: true, width: 14, roundCap: true, itemStyle: { color: p.colors[0] } },
        axisLine: { lineStyle: { width: 14, color: [[1, theme === "dark" ? "#243556" : "#E9EDF4"]] } },
        axisTick: { show: false },
        splitLine: { length: 8, lineStyle: { color: p.axis, width: 1 } },
        axisLabel: { color: p.muted, distance: 14, fontSize: 10 },
        pointer: { width: 4, length: "58%", itemStyle: { color: p.colors[0] } },
        anchor: { show: true, size: 8, itemStyle: { color: p.colors[0] } },
        title: { show: false },
        detail: {
          valueAnimation: true,
          offsetCenter: [0, "42%"],
          color: p.text,
          fontSize: 24,
          fontWeight: 600,
          formatter: `{value}${unit}`,
        },
        data: [{ value: spec.value, name: spec.title }],
      },
    ],
  };
}

function buildHeatmap(spec: Extract<ChartSpec, { type: "heatmap" }>, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  const values = spec.points.map((item) => item.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const xIndex = new Map(spec.x.map((label, index) => [label, index]));
  const yIndex = new Map(spec.y.map((label, index) => [label, index]));
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "item"),
    grid: { left: 24, right: 28, top: spec.title ? 76 : 52, bottom: 76, containLabel: true },
    xAxis: { type: "category", data: spec.x, splitArea: { show: true }, ...axisStyle(theme) },
    yAxis: { type: "category", data: spec.y, splitArea: { show: true }, ...axisStyle(theme) },
    visualMap: {
      min,
      max: max === min ? min + 1 : max,
      calculable: true,
      orient: "horizontal",
      left: "center",
      bottom: 2,
      textStyle: { color: p.muted, fontSize: 10 },
      inRange: { color: theme === "dark" ? ["#1E2C47", "#4F5BD5", "#62D6E8"] : ["#EEF2FF", "#4F5BD5", "#15A397"] },
    },
    series: [
      {
        type: "heatmap",
        data: spec.points.map((item) => [xIndex.get(item.x) ?? 0, yIndex.get(item.y) ?? 0, item.value]),
        label: { show: spec.points.length <= 40, color: p.text, fontSize: 10 },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: "rgba(0,0,0,0.25)" } },
      },
    ],
  };
}

function buildBoxplot(spec: Extract<ChartSpec, { type: "boxplot" }>, theme: ChartTheme): Record<string, unknown> {
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "item"),
    legend: legendOption(theme, spec.series.length > 1, spec.title ? 26 : 8),
    grid: { left: 24, right: 28, top: spec.title ? 76 : 52, bottom: 36, containLabel: true },
    xAxis: { type: "category", data: spec.x, ...axisStyle(theme) },
    yAxis: { type: "value", name: spec.y_axis_name || undefined, scale: true, ...axisStyle(theme) },
    series: spec.series.map((item, index) => ({
      name: item.name || `系列 ${index + 1}`,
      type: "boxplot",
      data: item.data,
      itemStyle: { borderWidth: 1.5 },
    })),
  };
}

function buildCandlestick(spec: Extract<ChartSpec, { type: "candlestick" }>, theme: ChartTheme): Record<string, unknown> {
  const p = THEMES[theme];
  const points = spec.x.length;
  const annotationMarks = buildAnnotationMarks(
    spec.annotations,
    theme,
    { category: "xAxis", value: "yAxis" },
    (annotation) => {
      const xIndex = spec.x.indexOf(String(annotation.x ?? ""));
      const row = xIndex >= 0 ? spec.series[0]?.data[xIndex] : undefined;
      if (!row || row.length !== 4) return null;
      // K 线事件圆点放在当日最高价上方，避免遮住实体
      return [annotation.x as string | number, row[3]];
    },
  );
  return {
    ...commonBase(spec, theme),
    tooltip: tooltipStyle(theme, "axis"),
    legend: legendOption(theme, spec.series.length > 1, spec.title ? 26 : 8),
    grid: { left: 24, right: 28, top: spec.title ? 76 : 52, bottom: points > 20 ? 64 : 36, containLabel: true },
    xAxis: { type: "category", data: spec.x, ...axisStyle(theme) },
    yAxis: { type: "value", scale: true, name: spec.y_axis_name || undefined, ...axisStyle(theme) },
    dataZoom:
      points > 20
        ? [
            { type: "inside", throttle: 50 },
            { type: "slider", height: 14, bottom: 4, borderColor: p.axis, textStyle: { color: p.muted, fontSize: 10 } },
          ]
        : undefined,
    series: spec.series.map((item, index) => ({
      name: item.name || `系列 ${index + 1}`,
      type: "candlestick",
      data: item.data,
      itemStyle: {
        color: p.colors[1],
        color0: p.colors[3],
        borderColor: p.colors[1],
        borderColor0: p.colors[3],
      },
      ...(index === 0 ? annotationMarks : {}),
    })),
  };
}

export function buildChartOption(spec: ChartSpec, theme: ChartTheme): EChartsOption {
  switch (spec.type) {
    case "line":
    case "area":
    case "bar":
    case "combo":
      return buildCartesian(spec, theme) as EChartsOption;
    case "pie":
      return buildPie(spec, theme) as EChartsOption;
    case "funnel":
      return buildFunnel(spec, theme) as EChartsOption;
    case "scatter":
      return buildScatter(spec, theme) as EChartsOption;
    case "radar":
      return buildRadar(spec, theme) as EChartsOption;
    case "gauge":
      return buildGauge(spec, theme) as EChartsOption;
    case "heatmap":
      return buildHeatmap(spec, theme) as EChartsOption;
    case "boxplot":
      return buildBoxplot(spec, theme) as EChartsOption;
    case "candlestick":
      return buildCandlestick(spec, theme) as EChartsOption;
  }
}
