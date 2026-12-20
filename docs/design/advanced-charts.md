# 高阶图表渲染技术方案

> 归档版本：2026-12-20  
> 代码入口：`backend/app/services/charts/`、`backend/app/agent/tools/chart_tool.py`、`backend/app/services/model_context.py`、`frontend/src/lib/chartSpec.ts`、`frontend/src/lib/chartOption.ts`、`frontend/src/lib/echarts.ts`、`frontend/src/components/common/EChartsDiagram.tsx`、`docs/knowledge-base/skills/chart-visualization/SKILL.md`

## 1. 目标与边界

### 1.1 目标
- 在会话正文中通过 Agent 工具生成可交互统计图表：tooltip、图例、数据缩放、复制图表数据、下载 PNG、明暗主题、响应式布局、弹窗放大。
- 统计图必须走 **`render_chart` + ChartSpec** 单一协议，后端 Pydantic 为唯一 schema 真源，前端只消费校验通过的 ChartSpec，不执行模型生成的 JS / ECharts option。
- 支持 12 类统计图：`line / area / bar / combo / pie / scatter / radar / funnel / gauge / heatmap / boxplot / candlestick`。
- 支持趋势/行情图的图上事件标注：`event`（事件竖线/点 + 文案）、`range`（区间）、`reference`（参考线）。
- 图表可随 Markdown 知识页保存、版本化、分享、公共发布，并进入 RAG 索引摘要。

### 1.2 边界
- Mermaid 继续负责流程图、时序图、状态图、类图、ER 图、甘特图等结构图；统计图不使用 Mermaid。
- 不支持模型手写 ` ```chart ` JSON，也不引入 `jsonrepair`。
- 本期 HTML 知识页不支持内嵌交互式图表（单文件自包含规则限制），需要交互图表使用 Markdown 知识页。
- 不支持自定义配色、渐变、三轴以上、组合图堆叠、markLine 任意自由配置等 ECharts 底层能力；高级视觉能力通过受控 ChartSpec 字段扩展。

## 2. 总体架构

```mermaid
flowchart TD
  A[Agent / 模型] -->|render_chart ChartSpec| B[backend chart_tool.py]
  B --> C[Pydantic ChartSpec 校验]
  C -->|失败| D[ok=false / kind=chart_error<br/>字段级错误回传模型]
  C -->|成功| E[chart_id + 标准化 spec]
  E --> F[SSE tool_result.detail]
  E --> G[ToolCall.data_json 落库<br/>kind=chart 豁免裁剪]
  F --> H[前端 MessageItem<br/>chart_id -> ChartSpec Map]
  H --> I[MarkdownContent 占位符拆分]
  I --> J[EChartsDiagram]
  J --> K[chartOption.ts<br/>ChartSpec -> ECharts option]
  K --> L[ECharts 按需加载渲染]
  E --> M["模型正文写 [[chart:chart_id]]"]
  M --> I
  E --> N[知识页保存：占位符 -> onefold-chart 块]
  N --> O[RAG 索引：chart_spec_to_text 摘要]
```

## 3. ChartSpec（唯一 schema 真源）

### 3.1 支持类型与字段

| type | 用途 | 关键字段 |
|---|---|---|
| `line` | 折线趋势 | `x`、`series[{name,data}]`、`smooth` |
| `area` | 面积/堆积面积 | `x`、`series`、`smooth`、`stack` |
| `bar` | 柱状/横向柱状/堆积柱 | `x`、`series`、`horizontal`、`stack` |
| `combo` | 柱线组合/双轴 | `x`、`series[{type:bar/line,y_axis_index}]`、`smooth`、`secondary_y_axis_name` |
| `pie` | 饼图/环形图/玫瑰图 | `items[{name,value}]`、`donut`、`rose` |
| `scatter` | 散点/气泡 | `series[{name,data:[[x,y]|[x,y,size]]}]`、轴名 |
| `radar` | 雷达图 | `indicators[{name,max}]`、`series[{name,data}]` |
| `funnel` | 漏斗图 | `items[{name,value}]` |
| `gauge` | 仪表盘 | `value`、`min_value`、`max_value`、`unit` |
| `heatmap` | 热力图 | `x`、`y`、`points[{x,y,value}]` |
| `boxplot` | 箱线图 | `x`、`series[{data:[[min,q1,median,q3,max]]}]` |
| `candlestick` | K 线图 | `x`、`series[{data:[[open,close,low,high]]}]` |

公共可选字段：`title`（≤80 字）、`x_axis_name` / `y_axis_name` 等。

### 3.2 校验规则与限制
- 基础配置：`extra="forbid"`、`allow_inf_nan=False`、字符串自动裁剪空白。
- 通用限制：
  - `series ≤ 6`（radar 3、boxplot 4、candlestick 3）；
  - 单系列点 `≤ 200`（candlestick 100、boxplot 50）；`x` 最多 200（candlestick 100、boxplot 50）；
  - pie/funnel `items ≤ 12`；radar `indicators ≤ 8`；heatmap `points ≤ 500`；
  - 单个 ChartSpec 序列化 ≤ 64KB。
- 数据业务校验：
  - 分类轴图：`series[i].data.length === x.length`；
  - `line/area/bar/combo` 数值系列支持 `float | null`，`null` 表示缺失点（如首日涨跌幅），整系列全 `null` 拒绝；
  - pie/funnel `value >= 0`；
  - gauge `max_value > min_value` 且 `min_value <= value <= max_value`；
  - heatmap 点的 `x/y` 必须属于 `x/y` 配置列表；
  - boxplot 五数须有序 `min <= q1 <= median <= q3 <= max`；
  - candlestick 每项 `[open, close, low, high]` 且 `low <= min(open,close)`、`high >= max(open,close)`；
  - combo 的 `smooth` 放在顶层（仅作用于 line 系列），不能放 series 内。

### 3.3 标注 `annotations`

适用于 `line / area / bar / combo / candlestick`，最多 8 条，`label` 必填 ≤120 字（图上建议 ≤18 字）。

| kind | 字段 | 渲染 |
|---|---|---|
| `event` | `x`、`label`、可选 `direction` | 该 x 处画低对比竖向虚线 + 对应数据点小圆点 + 横向胶囊标签；相邻事件标签上下交错 |
| `range` | `x`、`x_end`、`label`、可选 `direction` | 区间低透明度色块 + 淡虚线边框 + 顶部胶囊标签 |
| `reference` | `y`、`label`、可选 `direction` | 水平虚线 + 右侧胶囊标签 |

校验：
- 锚点 `x` / `x_end` 必须存在于 `x` 列表；`range` 的 `x` 不晚于 `x_end`；
- 三类字段互斥（event 不能带 y/x_end，range 不能带 y，reference 不能带 x/x_end）；
- `direction`：`up / down / neutral`，决定标注颜色，不改变数据；
- 非支持图表类型传 `annotations` 会被 Pydantic 拒绝。

前端渲染细节：
- 不使用 markLine 自带文字标签（ECharts 会把竖线标签旋转成竖排）；
- 事件圆点用 `markPoint`，label 按事件序号奇偶交替 top/bottom，避免相邻遮挡；
- 标签文本超过 22 字截断；完整文案引导写在正文或控制标签长度；
- 明暗主题色板：up 用上涨色，down 用下跌色，neutral 用主色；标签统一表面底色 + 方向色边框 + 轻阴影。

## 4. 工具与后端链路

### 4.1 `render_chart` 工具
- 描述中列出 12 类图表、字段选择规则、数据不得编造、单回答建议 ≤3 张图；工具 schema 给出 `annotations` 字段结构。
- 单 Run 最多 4 张图（按当前 Run 的 `ToolCall` 计数）。
- 参数校验失败：返回 `ok=False`、`data={"kind":"chart_error","errors":[...]}`，文本给出字段级错误，供模型修正重试。
- 成功结果：`{kind:"chart", chart_id, chart_type, title, spec}`；模型正文写 `[[chart:<chart_id>]]`，不应复述 JSON。
- 审计：
  - `tool_audit.serialize_tool_data` 对 `kind="chart"` 跳过 50 项列表/4000 字符裁剪，仅保留 `DATA_MAX=200KB` 总兜底；
  - `render_chart` 的审计参数只存摘要（type/title/series_count/items_count/points_count/x_count），避免 spec 重复落库。

### 4.2 通用界面上下文 `model_context` 与错误重试
- 新增通用隐藏上下文通道：`backend/app/services/model_context.py`。
  - `/api/chat` 支持 `model_context: list[ModelContextItem]`，限制 kind 白名单、单条 ≤8KB、总量 ≤16KB、最多 5 条；
  - 当前首类 kind：`chart_retry`，payload 放 `chart_id / title / error / spec_excerpt`；
  - 后端按 kind 渲染器注入 `system_note("model_context", ...)`；明确告知模型这是界面回传诊断，只用于修正渲染，不得向用户暴露字段/堆栈/原始 JSON；
  - 隐藏上下文不进入用户可见消息正文，但**完整进入上下文快照**，在上下文洞察里以“界面上下文”展示，便于排查；
  - 前端 `streamChat` / `useChatStream.send` 透传 `model_context`，`Chat.tsx` 监听 `onefold:chat-continue` 接收 `{message, modelContext}`；
  - 用户重试时只见语义消息：“重试图表《标题》”，错误细节不上屏。

### 4.3 图表错误卡片与 ErrorBoundary
- `ChartErrorCard`：统一承接前端 `parseChartSpec` 解析失败、后端 `chart_error`、工具校验失败；
  - 会话内显示“图表生成失败 + 重试生成”，不展示技术明细；
  - 重试点击发送语义消息 + 隐藏 `model_context.chart_retry`；
  - 知识页侧允许展示错误详情、原始数据与复制错误。
- 通用 `ErrorBoundary`：
  - 组件级：图表弹窗、Markdown 内图表、消息末尾兜底图表；
  - Markdown 级：`MarkdownContent` 外层，避免单个图表/Mermaid/公式异常拖垮整条消息；
  - 应用级：App 路由外层，防止白屏；`resetKey` 支持切换页面/内容自动恢复；
  - `EChartsDiagram` 的 ResizeObserver 回调补了 try/catch，兜住异步尺寸变化异常。

## 5. 前端渲染架构

### 5.1 懒加载与模块注册
`frontend/src/lib/echarts.ts` 动态 import：
- `echarts/core`、`echarts/charts`、`echarts/components`、`echarts/renderers`；
- 图表：Line/Bar/Pie/Scatter/Radar/Funnel/Gauge/Heatmap/Boxplot/Candlestick；
- 组件：Title/Tooltip/Grid/Legend/DataZoom/VisualMap/Aria；
- **标注组件：MarkLineComponent / MarkAreaComponent / MarkPointComponent**（按需模式必须注册，否则静默忽略）；
- CanvasRenderer；
- 无图表页面不会加载图表 chunk；加载失败可重试。

### 5.2 ChartSpec -> ECharts option
`frontend/src/lib/chartOption.ts`：
- 统一明暗主题色板、字体、tooltip、legend、grid、dataZoom；
- 留白：各图 grid 左右 24/28，顶部 76/52，底部按缩放加大；图表容器加内边距；
- 12 类图表 converter：折线/面积/柱状/组合（双轴、横向、堆积、平滑）/饼图（环形、玫瑰）/漏斗/散点（气泡）/雷达/仪表盘/热力/箱线/K线；
- 标注转换：
  - event -> markLine 竖线 + markPoint 圆点/胶囊 label；
  - range -> markArea 半透明区 + 边框 + label；
  - reference -> markLine 水平线 + label；
  - 横向柱状图自动映射 category/value 轴方向；
- 颜色与布局均从主题 token 派生，不在 ChartSpec 中接受自定义颜色/option。

### 5.3 图表组件与弹窗放大
`EChartsDiagram.tsx`：
- 管理单图实例生命周期（懒加载 ECharts、ResizeObserver、卸载 dispose）、`setOption(..., {notMerge:true})`、主题/spec 更新；
- 工具栏：复制 ChartSpec、下载 PNG、放大查看；
- 放大使用 **Radix Dialog 居中弹窗**，不是全屏覆盖：
  - 最大 `86vh`、宽 `calc(100%-48px)`、最大 `1200px`；
  - 图表区高度 `58vh`，最高 `600px`、最低 `340px`，四周 `24px` 留白；
  - 弹窗内重新挂载独立 ECharts 实例并自适应尺寸；支持 Esc/遮罩关闭、复制数据、下载 PNG；
- `ChartBlock.tsx`：知识页 `onefold-chart` 围栏解析，失败显示错误卡片/原始内容；会话内解析失败不静默丢图。

### 5.4 Markdown 与会话渲染
- `MarkdownContent.tsx`：
  - `pre` 节点识别 `language-onefold-chart` -> `ChartBlock`；
  - 顶层拆分 `[[chart:<id>]]` 占位符，用 `chartSpecs` Map 渲染 `EChartsDiagram`；
  - 缺 spec 时显示“图表生成中或数据不可用”；传入 `chartFailures` 展示解析错误卡片；
  - 支持 `allowChartRetry` 控制会话内重试按钮。
- `StreamingMarkdown.tsx`：流式阶段延迟渲染图表/Mermaid，避免半截图表跳动；结束后整体渲染。
- `MessageItem.tsx`：
  - 从当前消息 `tools` 中 `status==="ok" && data.kind==="chart"` 构建 `chart_id -> ChartSpec`；
  - 解析失败生成 `chartFailures` 并传占位符与尾部错误卡片；
  - 后端 `chart_error` 显示可重试卡片；
  - 未引用占位符的图表按工具调用顺序在消息末尾兜底展示；
  - 所有图表加载/错误均有卡片级隔离与 ErrorBoundary。

## 6. 模型指导与 Chart Skill

### 6.1 系统提示词
`backend/app/agent/context/context.py`（`SYSTEM_PROMPT_VERSION = 27`）明确：
- 统计图必须调用 `render_chart`，不要用 Mermaid、不要手写 JSON；
- 列出 12 类图表、null 缺失值、combo `smooth`、annotations 用法与标签简洁要求（建议 ≤18 字）、不得编造事件；
- 数据来自用户输入/检索/执行结果；成功后正文单独一行写 `[[chart:chart_id]]`；
- 保存 Markdown 知识页时写同一占位符。

### 6.2 Chart Visualization Skill
`docs/knowledge-base/skills/chart-visualization/SKILL.md`：
- 覆盖 12 类 ChartSpec 字段、合法 JSON 示例、通用限制；
- 数据准备流程（run_code/pandas、null 缺失值、移动平均、涨跌幅、箱线分位、K线聚合、点数控制）；
- 标注章节（event/range/reference、使用纪律、示例、排错）；
- 知识页保存与 RAG 注意点；
- 常见错误排查表与调用前检查清单（文档内 14 个 JSON 示例均通过 Pydantic 校验）。

## 7. 知识页保存与 RAG

- Markdown 知识页：
  - 模型 `save_knowledge_page_draft` 正文写 `[[chart:<chart_id>]]`；
  - 后端 `_resolve_chart_markers` 按当前 `run_id` 查询 `render_chart` 结果并校验 owner，把占位符替换为 `onefold-chart` 代码块（ChartSpec JSON）；
  - `validate_chart_markdown` 保存前再次 Pydantic 校验，拒绝残留未解析占位符，单页 ≤8 个图表；
  - 手动新建/编辑版本同样校验；版本历史/回滚/分享/公共发布自然携带图表。
- RAG：
  - `rag/parse.py` 识别 `onefold-chart` 块，不索引原始 JSON；
  - 使用 `chart_spec_to_text` 转成含标题、类型、系列与数据摘要的文本块进入索引。
- HTML 知识页暂不支持嵌入交互式图表（列为 Phase 2 静态 SVG + 数据表方案）。

## 8. 安全、性能与错误隔离
- 不执行模型生成 JS/ECharts option；所有 option 由前端代码从白名单 ChartSpec 生成。
- 限制 series/点数/分类数/标注数/总大小；tool 审计 200KB 上限；单 Run 最多 4 图。
- ECharts 动态按需加载，图表 chunk 独立；卸载 dispose；弹窗实例独立，不污染页内实例。
- 错误隔离：
  - 后端工具校验失败 -> `chart_error` + 字段错误回传模型重试；
  - 前端解析失败 -> `ChartErrorCard`，不静默丢图；
  - 渲染异常/异步尺寸异常 -> ErrorBoundary / ResizeObserver try-catch；
  - 重试错误通过通用 `model_context` 隐藏回传，界面只显示语义消息。

## 9. 限制与后续
1. HTML 知识页暂不支持交互图表（Phase 2 静态 SVG + 数据表）。
2. ChartSpec 不支持自定义配色、markLine 自由参数、坐标轴格式、组合图堆叠等高级视觉配置。
3. 图表数据来自模型/工具，提示词约束不得编造；复杂分析建议先通过 run_code 聚合校验再调用。
4. 单图失败重试受 Agent 步数上限约束；单 Run 4 图限制。
5. ECharts 按需 chunk 体积较大但懒加载；后续可按图表类型进一步拆分。
