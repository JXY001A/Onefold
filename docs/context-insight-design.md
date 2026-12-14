# 归一 · 上下文洞察数据模型与架构

> 文档目的：记录 Context Insight（上下文洞察）的采集、存储、统计口径、读取模型与前端架构，供设计与代码审查。
>
> 当前实现：`feat/system-improve-part08` / PR #15。
>
> 所有示意图使用 Mermaid，语雀新版 Markdown 可直接渲染；若当前空间未启用，可导出为图片后替换。

## 1. 目标与边界

### 1.1 目标

Context Insight 要回答四个问题：

1. 这一轮模型实际看到了什么上下文？
2. 这一轮新增了哪些内容？
3. 从第 1 轮到当前轮，累计有哪些内容？
4. 模型、工具和其他阶段分别耗时多少？

### 1.2 边界

当前实现包含：

- 每轮、每步的上下文快照
- 全量 / 增量两种展示
- 当前轮与累计内容明细
- 轮次时间线
- 条目的按需回源
- 工具调用耗时

暂不包含：

- 运行中的实时逐步推送
- 跨用户/管理员视角
- 记忆提取完成通知（已由通用消息盒子实现，见 `docs/memory-system-design.md`；不属于本文范围）
- 自动清理与归档策略

## 2. 术语

| 术语 | 含义 |
|---|---|
| Run / 轮次 | 一次用户提问到本轮回答结束 |
| Step / 步骤 | 一轮内的一次模型调用 |
| Snapshot | 某个 Step 的模型 prompt 快照 |
| Delta | 当前轮真正新增的内容 |
| Cumulative | 第 1 轮到当前轮的所有 Delta 累加 |
| Prompt token | 模型调用时真实输入的 token |
| 内容 token | 对条目正文做的粗略 token 估算 |
| 回源 | 根据 source 查找消息、文档块或工具审计记录 |

> 关键区别：`Prompt token` 是模型真实输入；`内容 token` 是洞察面板用于内容汇总的估算值。两者不能混用。

## 3. 总体架构

```mermaid
flowchart LR
  B[Browser React 上下文洞察] -->|latest / run / cumulative / item| API[FastAPI Context API]
  API --> S[(context_snapshots)]
  API --> M[(messages)]
  API --> T[(tool_calls)]
  API --> R[(runs)]
  API --> TR[(traces)]
  API --> C[(chunks / documents)]

  RT[AgentRuntime] -->|每次模型调用后| TC[TraceCollector]
  TC -->|上下文快照 payload| F[run_finalizer]
  F -->|save_context_snapshots| S
```

### 3.1 数据职责

| 数据源 | 职责 |
|---|---|
| `context_snapshots` | 记录每次模型调用的分类、条目、预览与 usage |
| `messages` | 助手最终回答正文、历史正文回源 |
| `tool_calls` | 工具参数、结果摘要、耗时 |
| `traces` | 模型/工具步骤耗时、步骤类型 |
| `runs` | 轮次、状态、归属 |
| `chunks/documents` | RAG 正文回源 |

## 4. 数据模型

### 4.1 ContextSnapshot

```text
context_snapshots
- id
- run_id
- conversation_id
- owner_key
- turn_no
- step_no
- model
- tokens_in
- tokens_out
- cache_hit_tokens
- cache_miss_tokens
- estimated
- payload_version
- payload_json
- size_bytes
- truncated
- created_at
```

唯一约束：

```text
(run_id, step_no)
```

读取权限按 `owner_key` 隔离；非本人返回 404。

### 4.2 payload_json

```json
{
  "version": 2,
  "step": 1,
  "usage": {
    "prompt_tokens": 4959,
    "completion_tokens": 1541,
    "cache_hit_tokens": 0,
    "cache_miss_tokens": 4959,
    "estimated": false
  },
  "categories": [
    {
      "key": "user_messages",
      "label": "用户消息",
      "tokens": 10,
      "items": [
        {
          "id": "current_query:1",
          "type": "user",
          "title": "问题预览",
          "tokens": 10,
          "preview": "问题预览",
          "precision": "exact",
          "source": {
            "type": "current_query"
          },
          "content": "完整正文"
        }
      ]
    }
  ]
}
```

条目公共字段：

| 字段 | 含义 |
|---|---|
| `id` | 快照内唯一 ID |
| `type` | user / assistant / system / tool_result / chunk / memory / skill 等 |
| `title` | 列表标题 |
| `tokens` | 内容 token 估算 |
| `chars` | 字符数 |
| `preview` | 列表预览 |
| `precision` | exact / ref / preview |
| `source` | 回源信息 |
| `content` | 可选，快照内正文 |

### 4.3 来源解析

| 条目类型 | 回源方式 |
|---|---|
| 用户/助手历史 | `source.message_id + run_id` |
| 当前问题 | `current_query` |
| RAG | `source.chunk_id + document_id` |
| 工具结果 | `tool_call_id` 或来源消息的 `tool_call_id` |
| 系统备注 | 快照正文，`source_alive=true` |
| 源删除 | 降级为预览 |

## 5. 采集链路

```mermaid
sequenceDiagram
  participant R as AgentRuntime
  participant L as LLM API
  participant T as TraceCollector
  participant F as run_finalizer
  participant DB as PostgreSQL

  R->>L: 发送 prompt + tools
  L-->>R: content / tool_calls / usage
  R->>T: add_context_snapshot(prompt_messages, status_bar, usage)
  Note over R,T: 此时本轮回答尚未 append<br/>快照代表“生成回答前的 prompt”
  R->>R: 追加 assistant / tool 消息
  opt 本步有工具调用
    R->>T: update_context_snapshot(同 step，包含 tool 消息)
    Note over R,T: 工具结果必须进入本轮洞察，<br/>不能等下一次模型调用
  end
  R->>F: Run 结束
  F->>DB: save_context_snapshots
```

### 5.1 为什么助手回答不在本轮 prompt

- 本轮 prompt 在模型回答前已经组装完成。
- 助手回答是模型输出，生成它时还不存在。
- 它只能在下一轮作为历史进入 prompt。
- 因此：
  - 本轮 prompt 不包含本轮最终回答；
  - 本轮最终回答属于本轮 Delta；
  - 下一轮它自然进入历史内容。

## 6. 读取链路

```mermaid
sequenceDiagram
  participant UI as InspectorContext
  participant H1 as useContextSnapshot
  participant H2 as useContextCumulative
  participant H3 as useContextItem
  participant API as Context API

  UI->>H1: 打开 / 轮次完成刷新
  H1->>API: GET /conversations/:id/context/latest
  API-->>H1: 全部 Run + delta_tokens / delta_categories
  H1->>API: GET /runs/:id/context
  API-->>H1: 选中轮详情 + timing + window

  UI->>H2: 选中 Run
  H2->>API: GET /runs/:id/context/cumulative
  API-->>H2: 第 1~N 轮累计分类与条目

  UI->>H3: 点击条目
  H3->>API: GET /runs/:sourceRun/context/steps/:step/items/:id
  API-->>H3: 正文 + source_alive + 工具耗时
```

### 6.1 API 职责

| API | 用途 |
|---|---|
| `GET /conversations/{id}/context/latest` | 全部轮次摘要，供时间线 |
| `GET /runs/{id}/context` | 选中轮详情、timing、窗口 |
| `GET /runs/{id}/context/cumulative` | 第 1~N 轮累计明细 |
| `GET /runs/{id}/context/steps/{step}/items/{id}` | 单条正文回源 |

### 6.2 刷新策略

- 一轮结束后，Chat 页面增加 `refreshKey`。
- `useContextSnapshot` 在后台重新拉取 latest 与选中轮详情。
- 新数据就绪前保留旧详情，避免面板闪烁。
- 当前不使用 SSE，不做实时逐步推送。

## 7. 统计口径

```mermaid
flowchart TD
  R1[第 1 轮] --> D1["Delta 1：基线资源 + Q1 + A1 + 工具 1"]
  R2[第 2 轮] --> D2["Delta 2：Q2 + A2 + 本轮工具 2"]
  RN[第 N 轮] --> DN["Delta N：QN + AN + 本轮工具 N"]

  D1 --> C1[Cumulative 1]
  D2 --> C2[Cumulative 2]
  DN --> CN[Cumulative N]

  C1 --> B1[全量柱 1]
  C2 --> B2[全量柱 2]
  CN --> BN[全量柱 N]
  CN --> TOP[当前上下文]
  CN --> FULL[右侧累计汇总]

  D1 --> X1[增量柱 1]
  D2 --> X2[增量柱 2]
  DN --> XN[增量柱 N]
  DN --> DELTA[右侧增量详情]
```

### 7.1 本轮增量 Delta

第 1 轮：

- 系统提示词
- 工具定义
- 初始记忆 / RAG / Skill / 状态
- 当前用户问题
- 当前助手回答
- 当前 Run 工具结果

后续轮次：

- 当前用户问题
- 当前助手回答
- **仅当前 Run 的工具结果**

工具结果过滤规则：

```text
source.run_id 为空       -> 属于当前 Run
source.run_id == 当前 Run -> 保留
source.run_id 为其他 Run  -> 丢弃
```

> 历史 prompt 中回放的工具结果不会冒充当前轮新增。

### 7.2 全量 Cumulative

```text
第 N 轮累计 = Delta 1 + Delta 2 + ... + Delta N
```

- 每条内容只算一次
- 全量柱严格递增
- 最后一根全量柱 = 顶部当前上下文
- 不受 10 轮限制，基于整个会话

### 7.3 百分比

```text
累计内容 token / MODEL_CONTEXT_WINDOW
```

注意：

- 这是“累计内容规模 ÷ 窗口”，不是真实 prompt 占用。
- 真实 prompt token 仍以快照 `tokens_in` 为准。
- 内容 token 由 `estimate_tokens` 估算。

### 7.4 右侧面板

| 模式 | 展示 |
|---|---|
| 全量 | 第 1~N 轮累计分类与条目，标题带“第 N 轮” |
| 增量 | 仅当前轮 |
| 无工具 | 不显示工具分类，提示“本轮未调用工具” |

### 7.5 耗时

| 指标 | 含义 |
|---|---|
| 总耗时 | Run 开始到结束 |
| 模型 | 所有 model trace 耗时 |
| 工具 | 所有 tool trace 耗时 |
| 其他 | 总耗时 - 模型 - 工具 |
| 模型本步 | 选中轮最后一次模型调用 |
| 输出 tok/s | tokens_out / 模型本步耗时 |

## 8. 前端组件架构

```mermaid
flowchart TD
  SI[SourceInspector] --> IC[InspectorContext]
  IC --> H1[useContextSnapshot]
  IC --> H2[useContextCumulative]
  IC --> H3[useContextItem]

  IC --> TOOL[ContextToolbar]
  IC --> COMP[ContextComposition]
  IC --> TIME[ContextTiming]
  IC --> LINE[ContextTimeline]
  IC --> LIST[ContextCategoryList]

  LIST --> DETAIL[ContextItemDetail]
  DETAIL --> MD[MarkdownContent]
  DETAIL --> COPY[CopyButton]
```

### 8.1 核心 Hook

| Hook | 职责 |
|---|---|
| `useContextSnapshot` | latest + 选中轮详情，后台原子刷新 |
| `useContextCumulative` | 第 1~N 轮累计明细 |
| `useContextItem` | 条目回源；支持来源 Run/Step |

### 8.2 核心纯函数

| 函数 | 职责 |
|---|---|
| `timelinePoints` | 全量累计 / 增量两套柱状图数据 |
| `visibleCategories` | 增量过滤；工具结果按当前 Run 过滤 |
| `categoryColor` | 12 色分类色循环 |

## 9. 关键不变量

1. 全量第 N 根柱 = Delta 1..N 之和。
2. 最后一根全量柱 = 顶部当前上下文。
3. 增量只包含当前轮。
4. 工具结果只属于实际调用它的 Run。
5. 累计明细每条内容只出现一次。
6. 累计条目 ID 为 `r{turn}:{original_id}`。
7. 累计条目携带 `detail_run_id / detail_step / detail_item_id`。
8. 耗时只属于选中轮次，不参与累计。
9. 不限制 10 轮，累计基于全部 Run。

## 10. 权限与安全

- 所有 API 按 `owner_key` 隔离。
- 游客与登录成员都可以查看自己的上下文。
- 非本人返回 404。
- 正文回源时再次校验会话归属或知识库可见性。
- 不向前端暴露其他用户的会话、消息或文档。

## 11. 性能与边界

| 项目 | 当前状态 |
|---|---|
| Run 数量 | 不限制 |
| 累计明细 | 每次按选中轮次聚合全部前置 Run |
| 快照正文 | 单条截断；总量有上限 |
| 长会话 | 累计接口可能变重 |
| 缓存 | 暂无累计结果缓存 |
| 实时性 | 轮次结束后刷新，无 SSE |

## 12. 审查重点

以下为当前实现事实，建议重点确认是否需要调整：

### 12.1 基线资源只计一次

系统提示词、工具定义、初始记忆/RAG/Skill/状态只来自第 1 轮。

后续记忆/RAG 更新不会追加到累计明细。

### 12.2 累计 token 是内容估算

- `ContextSnapshot.tokens_in` 是真实 prompt token。
- 累计面板使用条目 `estimate_tokens`。
- 顶部百分比不是实时窗口占用，而是累计内容规模。

### 12.3 缓存命中仍取选中轮

顶部 token 和分类是累计，但“缓存命中”来自选中轮快照 usage。

这两个指标目前不属于同一时间范围。

### 12.4 全部 Run 聚合

已取消 10 轮限制。

长会话下需要关注：

- 接口响应大小
- 前端渲染条目数
- 累计条目详情加载

### 12.5 旧快照兼容

- 旧工具结果可能缺少 `tool_call_id`。
- 耗时回退到“工具名 + 参数”匹配。
- 源已删除时只显示预览。

## 13. 审查结论模板

审查时可逐项确认：

- [ ] 全量 = 内容 Delta 累计，而不是 prompt token 累加
- [ ] 增量只包含当前轮
- [ ] 工具结果只归实际调用 Run
- [ ] 累计明细每条只出现一次
- [ ] 取消 10 轮限制
- [ ] 顶部 cache 是否应改为选中轮独立展示
- [ ] 后续记忆/RAG 更新是否需要进入累计
- [ ] 长会话是否需要分页或缓存
