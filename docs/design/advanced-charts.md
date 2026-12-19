# 高阶图表可视化技术设计（会话 + 知识库）

> 状态：已实现（2026-12-19）。代码为准：`backend/app/services/charts/`、`backend/app/agent/tools/chart_tool.py`、`frontend/src/lib/chartSpec.ts`、`frontend/src/lib/chartOption.ts`、`frontend/src/components/common/EChartsDiagram.tsx`。

## 1. 目标与边界
- 在会话正文中通过 Agent 工具生成可交互统计图表；支持 tooltip、图例、数据缩放、复制图表数据、下载 PNG、明暗主题与响应式。
- 统计图表统一走 `render_chart` 工具 + Pydantic 校验，不再支持模型手写 ` ```chart ` JSON，也不引入 `jsonrepair`。
- Mermaid 继续负责流程图、时序图、状态图、甘特图等结构图；统计图表不再使用 Mermaid。
- 图表可随 Markdown 知识页保存：内容持久化为 `onefold-chart` 围栏中的 ChartSpec，不保存 ECharts option / 可执行 JS。
- 本期不支持 HTML 知识页内嵌交互式图表（HTML 单文件自包含规则下会显著增大页面，列为 Phase 2 静态 SVG 方案）。

## 2. 总体架构

```text
模型调用 render_chart(ChartSpec 字段)
  → backend/app/agent/tools/chart_tool.py
  → Pydantic ChartSpec 校验（12 类判别联合）
      ├─ 失败：字段级错误作为 tool result 返回模型 → 模型下一轮重试（单 Run 最多 4 张）
      └─ 成功：生成 chart_id
           ├─ SSE tool_result.detail → {kind:"chart", chart_id, chart_type, title, spec}
           ├─ ToolCall.data_json 落库（kind=chart 豁免 50 项列表裁剪）
           └─ tool message 仅回传简短文本 + chart_id（不回传完整 spec）
  → 模型最终正文写 [[chart:<chart_id>]]
  → 前端 MessageItem 从当前消息 tools 构建 chart_id → ChartSpec Map
  → MarkdownContent 拆分占位符 → EChartsDiagram
      └─ chartOption.ts: ChartSpec → ECharts option（按需加载 echarts/core）
```

未引用兜底：模型如果忘记写占位符，前端在回答完成后按工具调用顺序把未引用的图表追加在消息末尾。

## 3. ChartSpec（唯一 schema 真源）
后端：`backend/app/services/charts/spec.py`（Pydantic v2）。
前端：`frontend/src/lib/chartSpec.ts`（TS 类型 + 防御性解析，字段名与后端一致 snake_case）。

### 3.1 支持类型（12 类）
| type | 含义 | 关键字段 |
|---|---|---|
| `line` | 折线趋势 | `x`、`series[{name,data}]`、`smooth` |
| `area` | 面积/堆积面积 | `x`、`series`、`smooth`、`stack` |
| `bar` | 柱状/横向柱状 | `x`、`series`、`horizontal`、`stack` |
| `combo` | 柱线组合（支持双轴） | `x`、`series[{type:bar/line,y_axis_index}]`、`secondary_y_axis_name` |
| `pie` | 饼图/环形图/玫瑰图 | `items[{name,value}]`、`donut`、`rose` |
| `scatter` | 散点/气泡 | `series[{name,data:[[x,y]或[x,y,size]]}]` |
| `radar` | 雷达图 | `indicators[{name,max}]`、`series[{name,data}]` |
| `funnel` | 漏斗图 | `items[{name,value}]` |
| `gauge` | 仪表盘 | `value`、`min_value`、`max_value`、`unit` |
| `heatmap` | 热力图 | `x`、`y`、`points[{x,y,value}]` |
| `boxplot` | 箱线图 | `x`、`series[{data:[[min,q1,median,q3,max]]}]` |
| `candlestick` | K 线图 | `x`、`series[{data:[[open,close,low,high]]}]` |

### 3.2 公共字段与限制
- 公共：`type`（必填）、`title`（≤80）、`x_axis_name` / `y_axis_name`（视类型）。
- 校验：`extra="forbid"`、`allow_inf_nan=False`；series ≤ 6、单系列点 ≤ 200、饼图/漏斗项 ≤ 12、雷达维度 ≤ 8、热力图点 ≤ 500、箱线/K线点数受限。
- 业务校验：
  - `series.data.length == x.length`；
  - 饼图/漏斗值 ≥ 0；
  - gauge 范围 `min < max` 且 `min <= value <= max`；
  - heatmap 点的 x/y 必须属于对应坐标列表；
  - boxplot 五数有序；candlestick low ≤ min(open,close) 且 high ≥ max(open,close)。
- 单图表 spec ≤ 64KB（Pydantic 字段上限 + 工具层约束）。

### 3.3 工具与审计
- 工具：`render_chart`，`group="always"`，对所有聊天身份可用；单 Run 最多 4 张图表（按 `tool_calls` 统计）。
- 参数校验失败：返回 `ok=False`、`data.kind="chart_error"`、字段级错误文本，供模型自我修正。
- 成功结果：`{kind:"chart", chart_id, chart_type, title, spec}`。
- `tool_audit.serialize_tool_data` 对 `kind="chart"` 跳过 `_clip_value` 的 50 项列表 / 4000 字符裁剪，仅保留 `DATA_MAX=200KB` 总兜底；`render_chart` 的 `args_json` 只存摘要（type/title/数量），避免完整 spec 重复落库。
- 历史恢复：`ToolCall.data_json` → `message_reader.tool_data` → 前端同一映射重建图表。

## 4. 前端渲染
- `frontend/src/lib/echarts.ts`：动态 import `echarts/core` + 按需注册 12 类图表与 Title/Tooltip/Grid/Legend/DataZoom/VisualMap/Aria 组件、CanvasRenderer；无图表的会话不加载图表 chunk。
- `frontend/src/lib/chartOption.ts`：ChartSpec → ECharts option。统一明暗主题色板、字体、tooltip、legend、grid、dataZoom（点数 > 12 / K线 > 20 时启用）、下载背景色。
- `frontend/src/components/common/EChartsDiagram.tsx`：懒加载初始化、ResizeObserver 自适应、卸载 dispose、主题/数据变更 `setOption(notMerge)`、复制 ChartSpec、下载 PNG、错误提示与加载态。
- `frontend/src/components/common/ChartBlock.tsx`：知识页 Markdown 中 `onefold-chart` 围栏解析与异常源码回退。
- `MarkdownContent.tsx`：
  - `pre` 分支识别 `language-onefold-chart` → `ChartBlock`；
  - 顶层识别 `[[chart:<chart_id>]]` 占位符，用 `chartSpecs` Map 渲染 `EChartsDiagram`；缺 spec 时返回“图表生成中或数据不可用”提示；
  - 与 Mermaid / KaTeX / 文件 chip / 代码高亮共用同一渲染入口。
- `MessageItem.tsx`：从工具结果构建 `chartSpecs`；向 `MarkdownContent` / `StreamingMarkdown` 传入；未引用占位符的图表在消息尾部兜底展示；流式阶段沿用现有 deferred diagram 机制。
- `ToolData` 新增 `kind="chart" | "chart_error"`、`chart_id`、`chart_type`、`spec`。

## 5. 系统提示词
文件：`backend/app/agent/context/context.py`（`SYSTEM_PROMPT_VERSION = 23`）。
- 明确统计图表必须调用 `render_chart`，不要用 Mermaid 画统计图、不要手写图表 JSON。
- 列出全部 12 类支持类型及选型建议（趋势/对比/组合/占比/关系/多维/转化/指标/矩阵/分布/行情）。
- 要求数据来自检索结果或用户输入，不得编造；成功后把 `[[chart:chart_id]]` 单独一行写进正文。
- 保存 Markdown 知识页时把同一占位符写进 `markdown_content`。
- 工具 schema（`RENDER_CHART_SPEC`）同步描述全部字段与类型要求。

## 6. 知识库保存方案
### 6.1 Markdown 知识页
- 模型调用 `save_knowledge_page_draft` 时正文写 `[[chart:<chart_id>]]`。
- `_save_sync` 调用 `_resolve_chart_markers`：按当前 `run_id` 查询 `tool_calls` 中 `render_chart` 结果（校验 Run owner 归属），把占位符替换为：
  ````markdown
  ```onefold-chart
  { "type": "...", ... }
  ```
  ````
- 校验规则（`backend/app/services/charts/markdown.py`）：
  - 所有 `onefold-chart` 块用 Pydantic 再校验；
  - 默认拒绝残留未解析 `[[chart:...]]`；
  - 单页最多 8 个图表；
  - 非法内容返回工具错误，由模型修正。
- 手动创建/编辑 Markdown 版本时 `store.create_page` / `create_pending_version` 同样校验图表块；版本历史、回滚、分享、公共发布天然携带图表。
- 前端知识页预览、阅读页、公共知识页、分享页都使用 `MarkdownContent`，自动支持 `onefold-chart` 渲染。

### 6.2 RAG 索引
- `backend/app/rag/parse.py::_markdown_blocks` 识别 `onefold-chart` 块，不索引原始 JSON；改为调用 `chart_spec_to_text` 生成摘要（标题、类型、系列名、数据摘要），作为普通文本块进入 chunk 管线。
- 图表数据仍保留在知识页 Markdown 中，检索与引用仅使用摘要，避免 JSON 污染向量/关键词索引。

### 6.3 HTML 知识页
- 本期不支持在 HTML 页面内嵌交互式 ECharts（单文件自包含要求与包体积冲突）；需要交互图表时使用 Markdown 知识页。
- Phase 2 可提供前端/后端导出的内联 SVG 静态图 + 数据表作为自包含快照（无 hover/缩放交互）。

## 7. 安全与性能
- 不执行模型生成的 JS/函数；ECharts option 完全由前端 `chartOption.ts` 根据校验后的 ChartSpec 生成。
- 数据/系列/类型白名单和大小限制；tool 审计大小上限 200KB；单 Run 图表上限 4。
- ECharts 按需动态加载，图谱 chunk 独立；图表组件卸载释放实例，ResizeObserver 跟随侧栏/全屏变化。
- 错误隔离：单个图表解析/渲染失败只降级当前图表，不影响整条消息；`MarkdownContent` 保持对 Mermaid/代码块兼容。

## 8. 测试与验证
- `backend/tests/test_charts.py`：
  - 12 类 ChartSpec 合法样例 + 非法样例；
  - `render_chart` 成功/校验失败返回；
  - `serialize_tool_data` 保留 120 点图表、普通工具 50 项裁剪、超限截断；
  - `onefold-chart` 校验、占位符解析、RAG 摘要；
  - 知识页保存从当前 Run 解析 `chart_id`，未知引用报错。
- `backend/tests/test_tool_pipeline.py`：新工具注册、执行派发、上下文快照契约。
- 前端：`npm run build`；临时页面实际渲染 line/pie/bar/radar 验证 ECharts 运行时、主题、工具栏。
- 本地浏览器验证 12 类图表交互与明暗主题切换（实施后手工核验）。

## 9. 限制与后续
1. HTML 知识页暂不支持交互式图表（Phase 2 静态 SVG+数据表）。
2. 图表数据来自模型生成，需提示词约束不得编造；关键数据可结合知识库/检索来源。
3. ECharts 完整按需 chunk 约 500KB 源体积（gzip 约 250KB 级），仅打开含图消息时加载；后续可进一步按图表类型拆分加载。
4. 占位符依赖模型遵循提示词；未写占位符时消息末尾兜底展示。
5. `render_chart` 失败重试依赖 Agent 循环步骤上限，暂未单独限制单图重试次数。
