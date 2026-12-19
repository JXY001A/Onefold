---
name: chart-visualization
description: Onefold 会话与知识页统计图表绘制规范。凡用户要求画图、可视化数据、分析趋势/对比/占比/分布/相关性/转化/行情，或需要给趋势图/ K 线标注事件、涨跌原因、事件区间、关键价位，或需要把图表保存到知识页时使用。覆盖 render_chart 的全部 12 种 ChartSpec（line/area/bar/combo/pie/scatter/radar/funnel/gauge/heatmap/boxplot/candlestick）、annotations 标注、字段限制、选型、数据准备、复杂图模板与排错。
version: v1.0.0
short_description: 用 render_chart 画好 12 类统计图表
---

# Onefold 图表绘制规范

Onefold 的统计图表统一通过 `render_chart` 工具生成，后端用 Pydantic 校验 ChartSpec，前端再转换为 ECharts。不要手写 ECharts option、不要用 Mermaid 代替统计图、不要在正文里输出图表 JSON。

## 一、核心原则

1. **数据真实**：所有数值必须来自用户输入、附件、检索结果或代码计算结果；不得编造数据点、日期、涨跌幅或统计量。
2. **先选型，再取数，再画图**：先明确这张图要回答的一个问题，再决定图表类型；不要为了"看起来丰富"硬塞多张图。
3. **一张图只回答一个问题**：复杂分析拆成 2~3 张图，通常比把所有维度塞进一张图更清楚。
4. **数量受控**：单次运行最多 4 张图，建议不超过 3 张；单图只保留必要的系列。
5. **缺失值用 `null`**：`line/area/bar/combo` 的缺失点必须写 `null`，不要用 `0` 或字符串替代；整组数据全为 `null` 会被拒绝。
6. **图表展示与正文分工**：调用成功后在正文单独一行写 `[[chart:chart_id]]`，用文字说明关键结论；不要复述图表 JSON，也不要声称用户已看到图片。

## 二、标准工作流程

1. **明确问题**：趋势、对比、构成、分布、相关、转化、多维对比、指标完成度还是行情？
2. **准备数据**：
   - 数据来自文档/网页时，先核对口径、单位和时间范围；
   - 数据多或需要计算时，先用 `run_code`（Python 3.12，预装 numpy/pandas）完成聚合、排序、统计和长度对齐；
   - 数据点超过 200 时先聚合、抽样或只保留最近一段；饼图/漏斗超过 12 项时合并"其他"或只保留主要项。
3. **验证数据形状**（调用前自查）：
   - 分类轴图：`series[i].data.length === x.length`；
   - 数值型系列只能是数字或 `null`，不能有 `"N/A"`、`"2,650.4"`、`"3.2%"` 这类字符串；
   - 图表数据量不超过下述硬限制。
4. **调用 `render_chart`**：一次只传一张图的完整 ChartSpec。
5. **处理失败**：工具返回 `chart_error` 时会给出字段级原因；按提示修正数据或字段后重试，不要原样重复调用。
6. **引用图表**：在最终正文单独一行写 `[[chart:<chart_id>]]`；若保存 Markdown 知识页，把同一占位符写进 `save_knowledge_page_draft` 的 `markdown_content`。

## 三、图表选型决策

| 分析目标 | 首选类型 | 说明 |
|---|---|---|
| 时间趋势 | `line` | 多条趋势对比；平滑用 `smooth: true` |
| 趋势 + 累计体量 | `area` | 单系列面积或 `stack: true` 堆积面积 |
| 类别对比/排名 | `bar` | 类别多或名称长用 `horizontal: true`；构成对比可 `stack: true` |
| 量级差异大/不同单位 | `combo` | 柱 + 线组合，第二系列放 `y_axis_index: 1` 走副轴 |
| 构成占比 | `pie` | 环形 `donut: true`；强调大小差异可用 `rose: true`；类别建议 ≤6 个 |
| 两变量关系/气泡 | `scatter` | 第 3 维大小用 `[x, y, size]` |
| 多维能力对比 | `radar` | 指标 5~8 个，系列 ≤3 条 |
| 阶段转化/流失 | `funnel` | 按数值从大到小展示，值必须 ≥0 |
| 单指标完成度 | `gauge` | 一个值 + 范围 + 单位，适合 KPI |
| 矩阵/时段分布 | `heatmap` | 两个分类维度的交叉值，格点建议 ≤20×20 |
| 分布/离散程度 | `boxplot` | 用五数概括，不要用平均值替代分布 |
| 行情 OHLC | `candlestick` | 每根 K 线 `[open, close, low, high]`，通常单系列 |

结构图（流程图、时序图、状态图、类图、ER 图、甘特图、时间线）继续使用 Mermaid，不属于 `render_chart`。

## 四、通用字段与硬限制

公共字段：

- `type`：必填，12 类之一。
- `title`：可选，最长 80 字；建议包含对象、时间范围和单位/口径。
- `x_axis_name` / `y_axis_name`：可选，最长 40 字；柱状/折线/面积/组合/散点/箱线/K线 支持对应轴名。
- 额外字段会被拒绝（`extra="forbid"`），不要传未列出的字段（如 `colors`、`legend`、`markLine`、`tooltip`、`grid`）。

硬限制：

- 系列数：最多 6 个（radar 最多 3，boxplot 最多 4，candlestick 最多 3）。
- 分类点数：`x` 最多 200（candlestick 100，boxplot 50）；scatter 每系列最多 200 点。
- 饼图/漏斗项最多 12；雷达维度最多 8；热力图点最多 500。
- `series.name` ≤60 字；数值不得为 `NaN`/`Infinity`；布尔值和格式化字符串不能作为数值。
- 单张 ChartSpec 序列化后不超过 64KB。
- 单次运行最多 4 张图；Markdown 知识页最多保存 8 张图。
- 图表数据能力边界：不支持自定义配色、渐变、三轴以上、组合图堆叠、桑基图/树图等；也不要通过代码伪造 ECharts option。
- 趋势/行情类图表支持 `annotations` 标注（事件、区间、参考线），详见第六节。

## 五、12 类 ChartSpec 用法

### 1. `line` 折线图

必填：`type: "line"`、`x`、`series`。可选：`smooth`、`title`、`x_axis_name`、`y_axis_name`。

```json
{
  "type": "line",
  "title": "2026 年各季度营收（万元）",
  "x": ["Q1", "Q2", "Q3", "Q4"],
  "x_axis_name": "季度",
  "y_axis_name": "营收（万元）",
  "smooth": true,
  "series": [
    {"name": "华东", "data": [120, 135, 128, 156]},
    {"name": "华南", "data": [98, 110, 121, 140]}
  ]
}
```

- 每条 `series.data` 必须与 `x` 等长；缺失点写 `null`（折线断开）。
- 每系列至少保留一个有效数字。
- 点数 >12 时自动启用缩放；但仍建议优先精简点数。

### 2. `area` 面积图

必填：`type: "area"`、`x`、`series`。可选：`smooth`、`stack`、`title`、轴名。

```json
{
  "type": "area",
  "title": "三产品月度销量（万件）",
  "x": ["1月", "2月", "3月"],
  "x_axis_name": "月份",
  "y_axis_name": "销量（万件）",
  "smooth": true,
  "stack": true,
  "series": [
    {"name": "A", "data": [12, 15, 18]},
    {"name": "B", "data": [8, 9, 11]}
  ]
}
```

- 面积图适合看趋势与累计构成；`stack: true` 时数值相加即为总量。
- 数据规则与 `line` 一致。

### 3. `bar` 柱状图

必填：`type: "bar"`、`x`、`series`。可选：`horizontal`、`stack`、`title`、轴名。

```json
{
  "type": "bar",
  "title": "2026 Q3 各区域销售额（万元）",
  "x": ["华东", "华南", "华北", "西南"],
  "x_axis_name": "区域",
  "y_axis_name": "销售额（万元）",
  "horizontal": true,
  "series": [
    {"name": "Q3", "data": [320, 285, 240, 198]}
  ]
}
```

- 分类名长、类别多时用 `horizontal: true`（分类轴变成纵轴）。
- 多系列可 `stack: true` 做堆积对比；不要给柱状图传 `smooth`。

### 4. `combo` 柱线组合图

必填：`type: "combo"`、`x`、`series`。`series[]` 每项必须有 `type`（`"bar"` 或 `"line"`）和 `data`；可选 `y_axis_index`（`0` 主轴、`1` 副轴，默认 0）。顶层可选 `smooth`（只作用于 `line` 系列）、`secondary_y_axis_name`、`title`、轴名。

```json
{
  "type": "combo",
  "title": "XAU/USD 近 5 日收盘价与日涨跌幅",
  "x": ["12-15", "12-16", "12-17", "12-18", "12-19"],
  "x_axis_name": "日期",
  "y_axis_name": "收盘价（USD/盎司）",
  "secondary_y_axis_name": "日涨跌幅（%）",
  "smooth": true,
  "series": [
    {"name": "收盘价", "type": "line", "y_axis_index": 0, "data": [3840.2, 3852.6, 3848.1, 3858.9, 3865.4]},
    {"name": "日涨跌幅", "type": "bar", "y_axis_index": 1, "data": [null, 0.32, -0.12, 0.28, 0.17]}
  ]
}
```

- 量纲差异大时把第二系列放 `y_axis_index: 1`，并写清 `secondary_y_axis_name`。
- 首项无法计算（如首日涨跌幅）时写 `null`，不要写 `0`。
- `smooth` 必须放顶层，不能放 series 里；组合图不支持 `stack`。

### 5. `pie` 饼图 / 环形图 / 玫瑰图

必填：`type: "pie"`、`items[{name,value}]`。可选：`donut`、`rose`、`title`。

```json
{
  "type": "pie",
  "title": "Q3 收入构成",
  "donut": true,
  "rose": false,
  "items": [
    {"name": "订阅", "value": 520},
    {"name": "增值服务", "value": 210},
    {"name": "广告", "value": 95}
  ]
}
```

- `value` 必须是非负数字；建议 item 数量 ≤6，小项合并为"其他"；总值必须 >0。
- `donut: true` 为环形图；`rose: true` 用半径差异强调数值差异，不要两者同时开启。
- 百分比由前端根据 value 计算，不要在数值里乘 100。

### 6. `scatter` 散点图 / 气泡图

必填：`type: "scatter"`、`series[{name,data}]`。可选：`x_axis_name`、`y_axis_name`、`title`。

```json
{
  "type": "scatter",
  "title": "广告投入与转化率",
  "x_axis_name": "投入（万元）",
  "y_axis_name": "转化率（%）",
  "series": [
    {"name": "活动 A", "data": [[10, 2.1, 18], [15, 2.4, 25], [22, 2.9, 34]]}
  ]
}
```

- 每个点支持 `[x, y]` 或 `[x, y, size]`；`size` 必须 >0，用来表示第三维（前端限制显示尺寸 6~40）。
- 坐标轴是数值轴，不是分类轴；`x_axis_name` / `y_axis_name` 必填感更强，建议写。
- 点较多时先抽样/聚合，避免过密。

### 7. `radar` 雷达图

必填：`type: "radar"`、`indicators[{name,max}]`、`series[{name,data}]`。可选：`title`。

```json
{
  "type": "radar",
  "title": "两款方案能力对比",
  "indicators": [
    {"name": "性能", "max": 10},
    {"name": "成本", "max": 10},
    {"name": "易用性", "max": 10},
    {"name": "扩展性", "max": 10}
  ],
  "series": [
    {"name": "方案 A", "data": [8, 6, 9, 7]},
    {"name": "方案 B", "data": [7, 9, 6, 8]}
  ]
}
```

- 指标 1~8 个，建议 5~8 个；系列最多 3 条；每条 data 长度必须等于 indicators 数量。
- `max` 必须 >0；所有 data 建议在 `0..max` 范围内，否则图形溢出难以比较。
- 不适合展示精确数值，适合多方案/多维水平对比。

### 8. `funnel` 漏斗图

必填：`type: "funnel"`、`items[{name,value}]`。可选：`title`。

```json
{
  "type": "funnel",
  "title": "注册转化漏斗",
  "items": [
    {"name": "访问", "value": 10000},
    {"name": "注册", "value": 3200},
    {"name": "激活", "value": 1850},
    {"name": "付费", "value": 420}
  ]
}
```

- `value` 必须 ≥0；前端按值降序展示，建议按阶段顺序传入且数据合理。
- 最多 12 项；阶段名尽量简短，避免标签重叠。

### 9. `gauge` 仪表盘

必填：`type: "gauge"`、`value`。可选：`min_value`（默认 0）、`max_value`（默认 100）、`unit`、`title`。

```json
{
  "type": "gauge",
  "title": "季度目标完成率",
  "value": 73.5,
  "min_value": 0,
  "max_value": 100,
  "unit": "%"
}
```

- 必须 `max_value > min_value` 且 `min_value <= value <= max_value`。
- 只适合单指标完成度，不要拿仪表盘画多系列。

### 10. `heatmap` 热力图

必填：`type: "heatmap"`、`x`、`y`、`points[{x,y,value}]`。可选：`title`。

```json
{
  "type": "heatmap",
  "title": "一周各时段活跃度",
  "x": ["周一", "周二", "周三"],
  "y": ["上午", "下午", "晚间"],
  "points": [
    {"x": "周一", "y": "上午", "value": 12},
    {"x": "周一", "y": "下午", "value": 28},
    {"x": "周二", "y": "上午", "value": 18}
  ]
}
```

- 每个点的 `x` / `y` 必须严格出现在 `x` / `y` 列表中（完全匹配字符串，不能用缩写或空串）。
- `x` 最多 50 个、`y` 最多 40 个、点最多 500 个；格点较多时建议精简到可读规模（如 ≤20×20）。
- 颜色范围自动根据 value 最小/最大值生成，不需要传颜色。

### 11. `boxplot` 箱线图

必填：`type: "boxplot"`、`x`、`series[{name,data}]`。可选：`y_axis_name`、`title`。

```json
{
  "type": "boxplot",
  "title": "各渠道订单金额分布",
  "x": ["自然搜索", "投放", "老客复购"],
  "y_axis_name": "订单金额（元）",
  "series": [
    {"name": "Q3", "data": [[30, 60, 120, 260, 600], [80, 150, 280, 520, 1100], [45, 90, 160, 310, 720]]}
  ]
}
```

- 每个数据项必须是 `[min, q1, median, q3, max]`，且满足 `min <= q1 <= median <= q3 <= max`。
- `series.data.length` 必须等于 `x.length`；系列最多 4 条，x 最多 50。
- 五数需要通过 `run_code`（如 `numpy.percentile`）从真实样本计算；没有样本时不要臆造箱线图。

### 12. `candlestick` K 线图

必填：`type: "candlestick"`、`x`、`series[{name,data}]`。可选：`y_axis_name`、`title`。

```json
{
  "type": "candlestick",
  "title": "XAU/USD 近 4 日 K 线",
  "x": ["12-16", "12-17", "12-18", "12-19"],
  "y_axis_name": "USD/盎司",
  "series": [
    {"name": "日 K", "data": [[3850, 3862, 3842, 3868], [3862, 3848, 3838, 3865], [3848, 3858, 3840, 3861], [3858, 3866, 3851, 3872]]}
  ]
}
```

- 每项严格为 `[open, close, low, high]`，并满足 `low <= min(open, close)`、`high >= max(open, close)`。
- `data.length == x.length`；x 最多 100；系列最多 3（通常 1 条）。
- 价格区间超过 20 根时前端自动开启缩放；日期/时间标签保持简短一致。

## 六、图表标注 annotations

适用于 `line`、`area`、`bar`、`combo`、`candlestick`；其他类型传 `annotations` 会被拒绝。每张图最多 8 条，`label` 必填且 ≤120 字。

三类标注：

| kind | 必填字段 | 渲染效果 | 典型用途 |
|---|---|---|---|
| `event` | `x`、`label` | 在分类轴 `x` 处画垂直虚线 + 文本标签 | 某天发生某事件、财报/政策/发布会导致上涨或下跌 |
| `range` | `x`、`x_end`、`label` | `x` 到 `x_end` 之间的半透明区间高亮 | 事件窗口、政策期、异常时段 |
| `reference` | `y`、`label` | 在数值 `y` 处画水平虚线 + 标签 | 支撑位、目标价、警戒线、均值线 |

字段说明：

- `x` / `x_end`：必须严格出现在该图表的 `x` 列表中（字符串完全一致，不能写日期缩写）；`range` 的 `x` 必须早于或等于 `x_end`。
- `y`：`reference` 必填，有限数字。
- `direction`：`up`（上涨/利好配色）、`down`（下跌/利空配色）、`neutral`（默认中性色）；只影响标注线与区间颜色，不会自动改写数据。
- `event` 不能同时传 `x_end` 或 `y`；`range` 不能传 `y`；`reference` 不能传 `x` 或 `x_end`。
- 水平柱状图（`bar.horizontal: true`）会自动把分类轴映射到正确的坐标方向，无需模型调整字段。

示例：

```json
{
  "type": "line",
  "title": "XAU/USD 近一个月走势",
  "x": ["12-08", "12-09", "12-10", "12-11", "12-12"],
  "x_axis_name": "日期",
  "y_axis_name": "收盘价（USD/盎司）",
  "series": [
    {"name": "收盘价", "data": [3820.5, 3832.1, 3892.4, 3881.0, 3902.8]}
  ],
  "annotations": [
    {
      "kind": "event",
      "x": "12-10",
      "label": "12-10 美联储议息：单日 +1.6%",
      "direction": "up"
    },
    {
      "kind": "range",
      "x": "12-08",
      "x_end": "12-09",
      "label": "数据发布前的观望期"
    },
    {
      "kind": "reference",
      "y": 3800,
      "label": "关键支撑位 3800"
    }
  ]
}
```

K 线事件标注示例（`candlestick` 同样支持）：

```json
{
  "type": "candlestick",
  "title": "近 3 日 K 线与事件",
  "x": ["12-09", "12-10", "12-11"],
  "y_axis_name": "USD/盎司",
  "series": [
    {"name": "日 K", "data": [[3840, 3850, 3835, 3855], [3850, 3892, 3845, 3900], [3892, 3881, 3870, 3898]]}
  ],
  "annotations": [
    {"kind": "event", "x": "12-10", "label": "议息结果公布后放量上涨", "direction": "up"}
  ]
}
```

标注使用纪律：

1. **不得编造事件**：`label` 中的日期、事件、原因必须来自用户输入或已检索到的事实；不确定时只写可验证的数据现象，如“12-10 单日上涨 1.6%”，不要臆测原因。
2. **标签简洁**：标注直接显示在图上，建议不超过 18 字，推荐格式“日期/短事件/影响”，例如“12-10 加息 -3.9%”；更长的原因分析写在正文，不要把长段落塞进 label（超过 22 字图上会省略）。
3. **控制数量**：一张图通常 1~3 条标注，最多 8 条；太多会遮挡曲线。
4. **锚点准确**：先确认 `x` 数组里的真实标签，再写 `annotations.x` / `x_end`；不要用月份简写或猜测日期格式。
5. **参考线只标关键值**：如支撑位、目标价、均值；不要把每个点都标成参考线。

## 七、复杂图组合策略

- **趋势 + 量能/涨跌幅**：`combo`：主线用 `line` 主轴，柱/柱状副指标用 `bar` + `y_axis_index: 1`；缺失前值用 `null`。
- **不同单位对比**：`combo` 双轴，不要强塞同一 `line` 导致柱线比例失衡；轴名必须带单位。
- **分布对比**：`boxplot` 多系列（≤4）比较渠道/月份分布；若需要看原始点，可另用 `scatter` 或正文说明。
- **矩阵规律**：`heatmap` 展示"星期 × 时段""地区 × 月份"等交叉强度；不要超过可读网格。
- **多指标评估**：`radar` 对比 2~3 个方案；指标归一化到同一 `max` 才有可比性。
- **占比 + 趋势**：拆成两张图（`pie` 看结构、`line`/`area` 看变化），不要在一张饼图里塞时间维度。
- **多图叙事**：最多 4 张图，正文按"结论 → 图表 → 解读 → 局限"组织。

## 八、数据准备脚本建议

可用 `run_code`（Python + numpy/pandas）完成计算，再复制结果到 `render_chart`：

- **移动平均**：前 N-1 项用 `null` 占位，不要用 0 或截断数组。
- **日涨跌幅**：首日没有前收，首项为 `null`；计算 `((close - prev) / prev) * 100`。
- **分位数/箱线**：`numpy.percentile(samples, [0, 25, 50, 75, 100]).tolist()`；注意四舍五入可读。
- **K 线聚合**：从分时数据按日计算 `open=first, high=max, low=min, close=last`，校验 high/low 与开收盘关系。
- **热力矩阵**：先 `pivot_table` 生成完整网格，再展开为 `{x, y, value}` 列表；缺格可省略或填 0（按业务含义决定）。
- **点数控制**：超过 200 点时按日/周/月重采样，或只展示最近 60~120 个点并说明范围。

## 九、图表设计规范

- **标题**：写清对象 + 时间范围 + 单位，例："2026 年 11-12 月各区域销售额（万元）"。
- **轴名**：纵轴写单位；双轴时两轴都必须写名称（`y_axis_name` + `secondary_y_axis_name`）。
- **系列名**：简短可辨；不要只写"系列1"。
- **饼图**：只表达部分与整体，类别过多改用柱状图；避免同时使用 `donut` 和 `rose`。
- **折线平滑**：趋势展示可 `smooth: true`；高频波动/金融数据默认不平滑，避免误导拐点。
- **柱状排序**：排名类图表建议先按值排序再传入；但时间序列不要按值排序。
- **数值精度**：金额/百分比合理保留 1~2 位小数；不要把字符串单位写进数值字段。
- **不硬凑**：只有 1 个数值且无范围时用文字；没有分布样本时不要画箱线图；没有真实数值时不要画图。

## 十、知识页保存

1. 先在当前会话调用 `render_chart` 获取 `chart_id`。
2. 调用 `save_knowledge_page_draft` 保存 **Markdown** 页面时，在 `markdown_content` 中原样写入：
   ```markdown
   结论说明……

   [[chart:c1234abcd]]
   ```
3. 后端会把占位符替换为 `onefold-chart` 代码块（内部是 ChartSpec JSON），并再次做 Pydantic 校验；每页最多 8 个图表。
4. 禁止在保存前手写 `[[chart:...]]` 指向不存在或不属于当前 Run 的 `chart_id`。
5. 若手动编辑 Markdown 的 `onefold-chart` 代码块，内容必须是合法 ChartSpec JSON；校验失败会阻止保存。
6. 当前 **HTML 知识页暂不支持交互图表**；需要图表请使用 Markdown 知识页，或只在正文中用文字说明。

## 十一、常见错误排查

| 报错/现象 | 原因 | 修正 |
|---|---|---|
| `series.N.data.M: Input should be a valid number` | 数值位置放了 `null` 但类型不被支持，或放了字符串/对象 | line/area/bar/combo 缺失点用 `null`；检查是否字符串；其他类型不支持 `null` |
| `series.data 至少需要一个有效数字` | 整组数据全是 `null` | 补真实数据或不要画空系列 |
| `Extra inputs are not permitted` | 传了未开放字段（如 `colors`、`markLine`）或 `smooth` 放到 `combo.series[]` | 只保留文档列出的字段；`combo` 的 `smooth` 放顶层 |
| `series.data 长度必须与 x 一致` | 数据点与分类轴数量不等 | 对齐数组；缺失尾部补齐 `null`（仅数值系列） |
| `series.N.type 必须是 bar 或 line` | `combo` 的系列 `type` 写错/缺失 | 每项显式写 `"type": "bar"` 或 `"line"` |
| `y_axis_index 只能是 0 或 1` | 组合图 axes 数超限 | 主系列 0，次系列 1 |
| 饼图/漏斗校验失败 | value 为负数，或 items 超过 12 项 | 合并小项、校验非负数 |
| 热力图报坐标不在列表 | 点的 x/y 与 `x`/`y` 字符串不完全一致 | 复制精确分类字符串，不要空串/缩写 |
| K 线校验失败 | 顺序写成 `[open,high,low,close]` 或高低价关系错误 | 固定 `[open, close, low, high]` 并满足 low/high 约束 |
| 箱线图校验失败 | 五数未排序或长度不足 5 | 使用 `[min,q1,median,q3,max]` 且数据与 x 等长 |
| 图表不显示/空白 | 忘记在正文写占位符；或数据未真正传入 | 正文单独一行写 `[[chart:chart_id]]`；检查工具是否成功返回 |
| 提示"图表生成中或数据不可用" | 引用了不存在的 `chart_id` 或工具结果不完整 | 使用最近一次成功返回的 `chart_id`，重新生成后再引用 |
| 标注报 `x 不在 x 列表中` | 标注锚点与 x 分类不完全一致 | 复制 x 数组中的精确标签，不要缩写/改格式 |
| 标注报 event/range/reference 字段错误 | 三类标注的必填/禁用字段混用 | event 只传 x；range 传 x+x_end；reference 只传 y |
| 标注报 `x 不能晚于 x_end` | range 起止顺序反了 | 交换 x 与 x_end，保持时间正序 |
| 非趋势图传 annotations 被拒绝 | 类型不支持标注 | 仅 line/area/bar/combo/candlestick 支持，其他类型移除 annotations |

## 十二、调用前检查清单

- [ ] 数据有真实来源，没有编造。
- [ ] 选型与问题匹配（趋势 line/area，对比 bar/combo，占比 pie，关系 scatter，多维 radar，转化 funnel，指标 gauge，矩阵 heatmap，分布 boxplot，行情 candlestick）。
- [ ] `x` 与每个 `series.data` 长度一致；需要缺失值时仅数值系列使用 `null`。
- [ ] 数值均为数字/`null`，无字符串、`NaN`、`Infinity`。
- [ ] 各类型硬限制未超限（系列/点数/items/indicators/points）。
- [ ] 标题、轴名、系列名、单位清晰。
- [ ] 如需标注事件/区间/参考线：仅用于支持的图表，锚点在 x 中、区间顺序正确、事件真实且标签简洁。
- [ ] 成功后正文单独一行输出 `[[chart:chart_id]]`，没有复述 JSON。
- [ ] 若保存知识页，使用 Markdown 并写入同一占位符。
