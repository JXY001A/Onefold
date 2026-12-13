# P2 契约：Trace、引用与 usage

- 版本：P2 ｜ 日期：2026-11-29 ｜ 状态：已实施（后端 trace/usage/citation + 前端引用展示）。
- 前置：P1 已通过（62 tests，迁移 head `c7d8e9f0a1b2`）。
- 范围：后端 usage/trace/citation + 前端引用展示；不做 Lab 页面、Run Diff API、静态 Demo、评测。

## 1. P2 目标

一条新文档问答必须能回答五个问题：

1. 本轮用了哪些上下文？
2. 检索到了什么？
3. 调用了什么工具、成功没有？
4. 几步、多久、多少 token？
5. 最终结论引用了哪些真实资料？

Trace 是旁路能力：写入失败只记日志，不影响聊天主链路。

## 2. usage 与成本

- `stream_with_tools` 捕获上游 `usage`（`prompt_tokens` / `completion_tokens`），在每个模型步结束时产出 `{"type":"usage", ...}`。
- 上游不给 usage 时，用 `estimate_tokens` 估算输入/输出，并在 trace 与 run 上标 `estimated`。
- 多步模型调用累加；`runs.tokens_in/tokens_out` 写入总和。
- 成本通过环境变量配置，不在代码里猜价格：
  - `PRICING_INPUT_PER_MTOK`
  - `PRICING_OUTPUT_PER_MTOK`
  - `PRICING_VERSION`
- 未配置价格时 `cost=None`、`pricing_version="unconfigured"`，UI 显示“成本未配置”；token 仍可用。

## 3. Trace 设计

新表 `traces`：

| 字段 | 说明 |
|---|---|
| id / run_id / step | 行标识、所属 run、步骤号 |
| kind | context / retrieval / model / tool / citation / fallback |
| name | 人类可读名称 |
| started_at / elapsed_ms | 时间线 |
| tokens_in / tokens_out / cost | 本步用量与成本；cost 可空 |
| error | 失败原因 |
| visibility | public / owner / admin / secret；P2 默认 owner |
| meta_json | 结构化摘要，≤4KB；不存 prompt/网页/记忆正文 |

- `context`：system/history/rag/memory 各段估算 token、chunk 数。
- `retrieval`：入选 chunk 数、top_k、rerank、文档 id 列表。
- `model`：模型名、是否带 tools、usage、耗时、estimated。
- `tool`：名称、参数摘要、成败、耗时；失败再写一条 `fallback`。
- `citation`：有效/无效编号数、来源数。
- 每 Run 最多 50 步；trace 落库失败只记 warning。
- 90 天保留；清理命令在 P4 做，本期不新增定时 worker。

## 4. 引用闭环

RAG 块编号 `[c1..cN]`：

```text
[c1 · 公共知识库 · 白皮书.pdf p.3 · 第2章]
<document_content>...</document_content>
```

- system prompt 明确：有资料时用 `[cN]` 标注；无资料不得编造编号；解释格式时用 `cN` 或代码格式，不写裸的 `[c1]` 示例。
- 解析支持 `[c1]`、`[c1][c2]`、`[c1,c2]`、全角括号；无效编号只标 `valid=false`，不改写正文。
- SSE 在 `done` 前发一次 `citation`；无引用不发。
- payload 固定为 `{items:[{id,kind,document_id,chunk_id,filename,page,heading_path,snippet,valid}]}`；`snippet ≤200` 字。
- `messages.citations_json` 自包含快照，不 join documents/chunks；原文删除后仍能显示来源和“原文已删除”。
- 历史消息 API 返回 `citations`；前端刷新后仍显示角标。

## 5. 前端展示

- `ChatMessage` 增加 `citations?: Citation[]`；`lib/sse.ts` 的 citation 事件写入最后一条 assistant。
- `MessageItem` 在正文下方渲染引用角标，点击后打开右侧「来源详情」。
- `SourceInspector` 的 sources 页签改为真实来源列表：文件名、页码、章节、片段、有效/无效；web 来源显示可点 URL。
- P2 不实现原文 PDF 定位；只展示快照与来源元信息。

## 6. 数据迁移 revision 2

| 变更 | 说明 |
|---|---|
| 新表 `traces` | 索引 `(run_id, step)` |
| `messages.citations_json` | Text，可空 |
| `runs.usage_estimated` | Boolean，默认 false |

## 7. 文件级改动

| 文件 | 改动 |
|---|---|
| `backend/app/models/trace.py` | 新模型 |
| `backend/app/models/chat.py` | `Message.citations_json`、`Run.usage_estimated` |
| `backend/migrations/versions/<rev2>_trace_citations.py` | 建表、加列、索引 |
| `backend/app/services/llm.py` | 捕获并产出 usage 事件 |
| `backend/app/services/pricing.py` | 新：价格版本与成本计算；未配置返回 None |
| `backend/app/agent/trace.py` | 新：TraceCollector，内存采集、截断 meta |
| `backend/app/agent/context.py` | RAG 编号 `[cN]` + prompt 引用规则 |
| `backend/app/agent/runtime.py` | 采集 context/retrieval/model/tool/fallback；结束解析引用；产出 citation |
| `backend/app/services/citations.py` | 新：正则解析、校验、快照 |
| `backend/app/services/trace_store.py` | 新：一次性落库，失败只日志 |
| `backend/app/services/run_store.py` | 保存 citations、usage、pricing、estimated |
| `backend/app/services/run_finalizer.py` | 接入 trace/citations/usage，全部容错 |
| `backend/app/services/message_reader.py` | 历史消息返回 citations |
| `backend/app/api/chat.py` | 把 runtime 产物交给 finalizer；SSE citation 透传 |
| `frontend/src/lib/chat.ts` | `Citation` 类型、历史映射 |
| `frontend/src/lib/sse.ts` | citation 事件类型 |
| `frontend/src/hooks/useChatStream.ts` | 写入最后一条 assistant 的 citations |
| `frontend/src/components/chat/CitationBadge.tsx` | 新：角标 |
| `frontend/src/components/chat/MessageItem.tsx` | 渲染角标、点击回调 |
| `frontend/src/components/chat/MessageList.tsx` / `Chat.tsx` | 传递引用选择 |
| `frontend/src/components/chat/SourceInspector.tsx` | sources 页签真实列表/详情 |

## 8. 验收

- `pytest` 全绿；`tsc --noEmit`；`npm run build`。
- 真实文档问答：回答中出现 `[cN]`；SSE 有 `citation`；刷新后角标仍在。
- trace 行数、kind、tokens、耗时、工具结果可读；工具失败时有 fallback。
- 上游 usage 缺失时 `estimated=true`，不把估算伪装成精确值。
- 引用自包含：硬删文档后历史消息仍显示来源快照。

## 9. 明确不做

Lab API/页面、Run Diff、静态 Demo、评测集、覆盖率、PDF 原文定位、web 引用生成、trace 实时轮询、自动清理调度。

## 10. 风险

| 风险 | 处理 |
|---|---|
| 上游 usage 缺失/形状不同 | 估算兜底并标 estimated |
| 模型不写 `[cN]` | prompt 明确规则；无引用时只返回来源列表，不伪造 |
| 引用快照过大 | snippet 截 200 字，meta ≤4KB |
| trace 拖慢聊天 | 内存采集，finalizer 一次性落库，失败不阻断 |
| 历史渲染回归 | 只增 `citations` 字段，不改既有折叠结构 |
