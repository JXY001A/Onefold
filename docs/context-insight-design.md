# 归一 · 上下文洞察技术架构与设计

> 文档目的：记录 Context Insight（上下文洞察）的采集、存储、统计口径、压缩机制、读取模型与前端架构，供设计与代码审查。  
> 归档版本：2026-12-20（含真实模型窗口压缩、压缩时间线标注、窗口/累计双口径）  
> 代码入口：`backend/app/services/runs/context_store.py`、`backend/app/agent/context/`、`backend/app/services/history/`、`backend/app/api/chat/context.py`、`frontend/src/lib/context.ts`、`frontend/src/lib/contextTimeline.ts`、`frontend/src/components/chat/context/`

## 1. 目标与边界

### 1.1 目标
Context Insight 要回答并可视化以下问题：

1. 这一轮模型实际看到了什么上下文？每类内容各占多少 token？
2. 这一轮新增了哪些内容（增量）？
3. 从第 1 轮到当前轮，历史累计有哪些内容（累计，包括已被压缩的原文）？
4. 上下文压缩何时发生、压缩了哪些轮次、摘要占多少 token、哪些摘要已生效或待生效？
5. 模型、工具和其他阶段分别耗时多少？

核心原则：**洞察必须与真实发送给模型的上下文一致**。被压缩的原文不再进入当前窗口统计；摘要以 `conversation_summary` 分类计入当前窗口；交互界面保持不变，仅修正数据结构、统计口径与展示。

### 1.2 边界
- 洞察数据用于展示与排查，不参与模型推理；快照只读保存，不回写 Prompt。
- 原历史消息、工具调用与摘要数据源不被破坏；快照历史保留（不物理删除），但窗口统计按压缩边界修正。
- 本期不做精确 tokenizer 计数，仍以模型返回的 `prompt_tokens` 为主口径、内容估算为辅；归类 token 按实际 `prompt_tokens` 比例缩放。
- 不做跨会话对比、导出报表等分析能力。

## 2. 总体架构

```mermaid
flowchart TD
  A[用户消息 / 历史 / 记忆 / RAG] --> B[context.py 构造系统提示词与消息]
  B --> C[context_notes system_note<br/>含 conversation_summary / model_context]
  C --> D[Agent 每步调用模型]
  D --> E[TraceCollector 收集每步上下文]
  E --> F[snapshot_history 生成 normalized payload]
  F --> G[ContextSnapshot 落库 JSONB]
  G --> H[finalizer 写入 prompt_tokens 等实际值]
  H --> I[context_store 读取聚合]
  I --> J["/api/chat/context/latest<br/>/api/chat/context/run<br/>/api/chat/context/cumulative<br/>/api/chat/context/item"]
  J --> K[InspectorContext 上下文洞察面板]
  G --> L[history_compaction 定时触发]
  L --> M[ConversationSummary 落库 + 更新 summarized_until_turn_no]
  M --> B
  M --> I
```

## 3. 数据采集与存储

### 3.1 ContextSnapshot
- 每次 Agent 运行每步保存一条 `ContextSnapshot`：`conversation_id`、`run_id`、`step`、`turn_no`、`payload`（JSONB）、`tokens_in/tokens_out`、`created_at`。
- `payload` 为归一化的上下文结构，包含 `sections` / `items`、分类 token 估算、工具结果快照、实际窗口信息。
- 单快照超过 64KB 时执行收缩策略（保留关键分类与条目摘要），`MAX_ITEMS=64`。
- `tokens_in` 以模型实际返回的 prompt token 为准；同时保留内容估算 token，用于每条内容归类与占比缩放。

### 3.2 条目与回源
- 每个 item 含 `id`、`kind`、`title`、`content`、`source` 等；`kind` 包括 system / tools / memory / rag / history / conversation_summary / model_context 等。
- `context_store` 的 `/item` 接口按 `item_id` 回源取完整正文，供浏览器展开；浏览器对已有 `item.content` 的条目不重复回源。
- `snapshot_history.NOTE_TITLES` 定义内部备注展示标题：`conversation_summary -> 会话摘要`、`model_context -> 界面上下文`。
- `conversation_summary` note 的 `_meta.summaries` 写入 item 的 `source.summaries`（含 `summary_id/from_turn_no/to_turn_no/summary_tokens/source_tokens/summary_text`），供读取层识别已生效摘要。旧快照没有该结构时，用正则 `\[第 X-Y 轮\]` 兼容解析。
- 隐藏上下文（`model_context`）不进入用户可见聊天正文，但**完整进入上下文快照**，在洞察中作为“界面上下文”展示，用于排查。

### 3.3 system_note 元数据
- `backend/app/agent/context/context_notes.py`：`system_note(kind, content, *, meta=None)` 将 `meta` 放入内部 `_meta` 字段；`strip_internal` 在发送模型前剥离所有 `_` 开头字段。
- 因此 `_meta` 只服务于快照与洞察，不泄漏进模型 Prompt。

## 4. 读取 API 与字段

`backend/app/api/chat/context.py`：

| 接口 | 作用 | 关键返回 |
|---|---|---|
| `/api/chat/context/latest` | 时间线概览 | `runs[]`、`compressions[]`（扁平化并按 `(from_turn_no,to_turn_no,applied_turn_no)` 排序后赋 `compression_no=1..n`）、`latest_run_id` |
| `/api/chat/context/run` | 选中轮次详情 | `window_tokens`、`compact_ratio`、`compact_threshold`、`steps[]`、选中 step payload、耗时 |
| `/api/chat/context/cumulative` | 历史累计口径 | `cumulative_context`（分类、token、items） |
| `/api/chat/context/item` | 回源条目正文 | 单条目完整内容 |

`recent_runs` 每轮返回：
- `delta_categories/delta_tokens`：本轮新增分类与 token；
- `window_tokens/window_categories`：本轮真实窗口占用与构成；
- `window_cache_hit_tokens/window_cache_miss_tokens/window_estimated/window_truncated`；
- `compressions`：本轮生效的压缩事件（含 `from_turn_no/to_turn_no/summary_id/summary_tokens/source_tokens/pending`）；
- `has_snapshot`。

## 5. 统计口径

### 5.1 当前窗口（顶部概览）
- 顶部“当前上下文”**固定跟随最新轮的最近真实窗口**，不随用户点击历史轮次变化。
- 窗口大小来自模型实际 `prompt_tokens`（`window_tokens`）；快照/估算缺失时标记 `window_estimated`，被截断时标记 `window_truncated`。
- 被压缩轮次的原文**不再计入**当前窗口统计；`conversation_summary`（摘要）计入当前窗口。
- 展示压缩阈值：`compact_threshold = model_context_window * history_compact_ratio`（当前默认 `1,000,000 * 0.50 = 500,000`），并显示缓存命中信息。

### 5.2 时间线两种口径
- **累计**：从第 1 轮开始累加到当前轮的所有 token（**包含已压缩的历史原文**），每次生成新摘要时额外计入摘要变化（synthetic summary item）。这是“历史累计”口径。
- **增量**：当轮新增的 token（`delta`）。
- 前端 `contextTimeline.ts`：
  - `timelinePoints(runs, mode)`：`total` 模式累加每轮 delta；`delta` 模式取当轮 delta；
  - `visibleCategories(categories, barKeys, mode, runId)`：`delta` 模式隐藏 `history`，但**不再隐藏 `conversation_summary`**（保留摘要可见）。

### 5.3 压缩后的窗口与累计
- 窗口分类：`_window_categories(payload)` 取归一化 payload 的分类 token；`conversation_summary` 作为独立分类。
- 累计分类：`cumulative_context` 按时间正序累加 `_delta_sections`，跳过原始 `conversation_summary` 分类避免重复，再为每条 fresh 摘要生成 synthetic item（`summary_text` + 原始 `_item_id`）。
- 旧快照的兼容解析：`SUMMARY_RANGE_RE = re.compile(r"\[第\s*(\d+)\s*[-–—~]\s*(\d+)\s*轮\]")`，解析出 `legacy:{from}-{to}` 作为摘要标识。

### 5.4 待生效摘要（pending）
- `_pending_summary_rows(db, conversation_id, seen_ids, seen_ranges)`：查询已存在于 `ConversationSummary` 但尚未进入任何快照的 active 摘要。
- 这些摘要作为 `pending=true` 挂到最新轮（`recent_runs` 的 `result[0]`）并计入 delta；在 `cumulative_context` 末尾加入为“待生效”条目；`_public_summary_meta` 去掉 `summary_text/_item_id`。
- 场景：手动/异步压缩刚完成但下一轮尚未产生快照时，界面仍能看到压缩已发生（“下一轮生效”）。

## 6. 上下文压缩机制

### 6.1 配置
| 配置 | 默认 | 说明 |
|---|---|---|
| `model_context_window` | `1_000_000` | 真实模型上下文窗口，用于压缩阈值与洞察窗口占比 |
| `history_compact_ratio` | `0.50` | 当前窗口占模型窗口比例达到该值时触发压缩（可调，便于调试） |
| `history_summary_max_tokens` | `1200` | 摘要输出上限 |
| `history_raw_runs` | `4` | 保留原始轮次上限，触发压缩时动态从 4 降到 1 |
| `context_full_runs` | `2` | 最近 N 轮完整回放工具正文 |
| `context_tool_result` | `6000` | 更早工具结果预算 |
| `SUMMARY_KEEP` | `2` | 注入模型时保留的最近 active 摘要数量 |

### 6.2 触发判断
`backend/app/services/history/history_compaction.py`：
- `_current_context_tokens(db, conversation_id, after_turn_no=0)`：取 `turn_no > after_turn_no` 的**最大** `ContextSnapshot.tokens_in`（扫描未压缩轮次的峰值），而不是只看最新快照——避免“峰值超阈值后下一轮因其它原因回落而永远不触发”的漏压。
- `threshold = int(model_context_window * history_compact_ratio)`；`current_tokens < threshold` 返回 `None`。
- `_prepare_compaction`：在 `keep_raw` 从 `base_keep` 递减到 1 时，寻找 `len(recent_turns) > keep_raw` 且 `cutoff > current_until` 的批次，确保有可压缩的旧轮次。
- 压缩计划字段：`from_turn_no/to_turn_no/source_text/source_tokens/current_tokens/threshold_tokens/keep_raw`。

### 6.3 摘要生成与源文本
`history_summary.py`：
- 源文本格式化 `format_runs_for_summary`；`summary_source_max_chars()` 动态上限 `max(24_000, min(200_000, window // 2))` 字符；`SUMMARY_SOURCE_MIN_CHARS=24_000`、`SUMMARY_SOURCE_MAX_CHARS=200_000`。
- `estimate_tokens`：中文 1 字 ≈ 1 token，其他约 4 字符 ≈ 1 token。
- `_summarize_source`：调用模型 `chat(..., max_tokens=settings.history_summary_max_tokens, temperature=0.2)`；`SUMMARY_PROMPT_VERSION="history_summary_v1"`。
- 摘要落库 `ConversationSummary`：`from_turn_no/to_turn_no/turn_no/summary/summary_tokens/source_tokens/model/prompt_version/status`。

### 6.4 落库一致性
- `_save_compaction`：`with_for_update` 校验 `summarized_until_turn_no == current_until` 后才写入并推进指针；`IntegrityError` 幂等处理（并发重复压缩不报错）。
- `schedule_compaction` 创建异步 task 并用 `_COMPACTION_TASKS` 保活；`maybe_compact_history` 单次压缩，失败仅记录日志，不影响会话主流程。

### 6.5 注入模型（history_context.py）
- 读取最近 `SUMMARY_KEEP=2` 条 active 摘要（`to_turn_no <= summarized_until`），注入 `system_note("conversation_summary", ..., meta={"summaries":[...]})`。
- 只加载 `turn_no > summarized_until` 的原始轮次（最多 20 轮）；最近 `context_full_runs=2` 完整回放，更早只保留文本与 tool_notes；`trim_tool_results` 控制预算，`context_tool_result=6000`。
- 摘要正文进入 Prompt，使模型了解被压缩历史；原始旧轮不再发送。

### 6.6 旧快照兼容
- 历史已生成的快照不删除、不重写；读取层根据 `source.summaries` 或正则解析识别摘要与压缩区间。
- 读取层按应用顺序计算每个压缩在哪个轮次生效（`applied_turn_no/applied_run_id`），形成时间线 `compressions` 事件。

## 7. 前端展示

### 7.1 时间线压缩标注
`ContextTimeline.tsx` / `ContextTimelinePlot.tsx`：
- `ContextTimeline` 接收 `compressions` 并传给绘图组件；标题显示 `第 1–N 轮 · 累计/增量`。
- 绘图组件在 columns 容器内按 `to_turn_no` 找到边界列，绘制竖向虚线 `border-l border-dashed`（`left = boundaryIndex * 19 + 18.5`），顶部渲染“压缩 N”胶囊（如“压缩 1”“压缩 2”），支持 Tooltip。
- Tooltip 文案：`压缩 {compression_no}：第 {from}–{to} 轮原文已压缩，不再进入上下文窗口统计；摘要计入窗口（下一轮生效）`。
- 每轮柱体保留压缩小图标；`ContextTimelineTooltip` 显示压缩区间、摘要 tokens、原 tokens、“下一轮生效”标记；模式文案为“累计/增量”。
- `TimelineModeSwitch` 标签“累计/增量”。

### 7.2 顶部概览与上下文构成
`InspectorContext.tsx`：
- 顶部 `overviewStep` **固定跟随最新轮真实窗口**：优先用 latest run 的 `window_tokens/window_categories` 合成 `ContextStepSummary`（选中最新轮时可用 detail composition），不随点击历史轮次改变。
- `ContextComposition` 展示“当前窗口实际模型输入 · 压缩阈值 50%（500.0k）· 缓存命中… · 实际/估算”，接收 `compactRatio` / `compactThreshold` props（来自 `/run` 详情）。
- 历史轮次的点击只影响下方时间线选中与浏览器内容，不影响顶部窗口概览。

### 7.3 上下文浏览器
`ContextBrowser.tsx`：
- 模式切换“累计/增量”；`openModal` 对已有 `item.content` 的条目不回源，提升展开速度。
- 累计模式浏览器过滤按 `barKeys`；增量模式用 `visibleCategories(categories, barKeys, mode, runId)`；若当前轮有 `point.compressions` 且 detail 无摘要分类，补充 `cumulative` 中的 `conversation_summary`（含 pending 摘要），确保摘要内容可见。
- 摘要条目展示“待生效”状态。

### 7.4 相关组件
- `ContextTimeline.tsx`：时间线容器与图例。
- `ContextTimelinePlot.tsx`：堆叠柱、压缩竖线与胶囊。
- `ContextTimelineTooltip.tsx`：单轮/压缩明细 tooltip。
- `ContextBrowser.tsx`：分类列表与条目详情弹窗。
- `ContextComposition.tsx`：窗口构成条与图例。
- `InspectorContext.tsx`：面板编排、数据请求与选中态。
- `hooks/useContextCumulative.ts`：累计浏览器数据请求。
- `lib/context.ts`：类型定义（`ContextCompression/ContextCompressionEvent/ContextRun/ContextLatest/ContextRunDetail`）。
- `lib/contextTimeline.ts`：口径与分段计算。

## 8. 限制与后续
1. Token 归类仍依赖估算并按 `prompt_tokens` 缩放，非精确 tokenizer；内容结构变化可能造成轻微偏差。
2. 快照保留全部历史，未做自动清理；长期会话可考虑按保留策略归档。
3. 压缩仅按轮次边界做单次摘要，超长单轮或工具输出极端情况仍受摘要源文本上限与摘要 token 上限约束。
4. `history_compact_ratio` 为全局配置，暂不支持按用户/会话单独配置；调试修改需重启配置生效。
5. 时间线压缩竖线位置依赖固定列宽假设（19px 步进）与 `to_turn_no` 边界，如列宽样式调整需同步更新。
