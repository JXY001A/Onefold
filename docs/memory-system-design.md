# Onefold 记忆系统总体架构与设计

> 版本：2026-12-13  
> 状态：P0 已实现（真实提取、真实记忆中心、通用消息盒子、SSE 通知）  
> 代码为准：本文与实现冲突时，以 `backend/app/services/memory/`、`backend/app/api/inbox/` 为准。

## 1. 目标与范围

长期记忆解决四个问题：

1. 让模型跨会话记住用户是谁、在做什么、偏好如何表达。
2. 自动从对话中提取稳定事实，而不是让用户重复填写资料。
3. 让用户看得见、改得动、删得掉自己的记忆。
4. 在不破坏对话前缀缓存的前提下，让新记忆及时进入后续轮次。

本文覆盖：

- 记忆提取、存储、检索、注入、管理
- 会话级快照与增量台账
- 通用消息盒子、SSE 通知和前端交互
- 数据模型、失败降级、当前限制与后续演进

不覆盖：RAG 文档记忆、Skill、MCP 接入。

---

## 目录

1. [目标与范围](#1-目标与范围)
2. [一句话架构](#2-一句话架构)
3. [设计原则](#3-设计原则)
4. [数据模型](#4-数据模型)
5. [写入链路：从一条消息到一条通知](#5-写入链路从一条消息到一条通知)
6. [读取链路：快照 + 增量](#6-读取链路快照--增量)
7. [缓存安全设计](#7-缓存安全设计)
8. [通用消息盒子与 SSE](#8-通用消息盒子与-sse)
9. [记忆管理（记忆中心）](#9-记忆管理记忆中心)
10. [任务状态与运维](#10-任务状态与运维)
11. [关键配置](#11-关键配置)
12. [失败与降级](#12-失败与降级)
13. [当前限制与后续规划](#13-当前限制与后续规划)
14. [代码地图](#14-代码地图)

## 2. 一句话架构

记忆系统由两条解耦链路组成：

- **在线读取链路**：聊天请求同步读取“冻结快照 + 尾部增量”，拼进上下文。
- **离线写入链路**：聊天结束后异步提取记忆，写库并发布消息盒子通知。

自动提取永远是旁路能力：worker 挂了、模型失败、通知失败，都不能影响聊天主链路。

```mermaid
flowchart LR
  subgraph Client["前端"]
    Chat["聊天页"]
    Mem["记忆中心 /memory"]
    Inbox["消息盒子 /inbox"]
    Menu["头像菜单 / 未读角标"]
    Stream["InboxProvider + SSE"]
  end

  subgraph API["FastAPI"]
    ChatAPI["/api/chat"]
    MemAPI["/api/memory"]
    InboxAPI["/api/inbox + /stream"]
    Finalizer["run_finalizer"]
  end

  subgraph Worker["memory worker"]
    Claim["claim job"]
    Extract["模型结构化提取"]
    Store["apply_extraction"]
  end

  subgraph DB["PostgreSQL"]
    Conv[("conversations")]
    Items[("memory_items")]
    Jobs[("memory_jobs")]
    Events[("memory_events")]
    Updates[("memory_updates")]
    InboxDB[("inbox_messages")]
  end

  LLM[["DeepSeek / OpenAI 兼容模型"]]

  Chat --> ChatAPI
  ChatAPI --> Conv
  ChatAPI --> Finalizer
  Finalizer --> Jobs
  Worker --> Claim --> Jobs
  Worker --> Extract --> LLM
  Extract --> Store
  Store --> Items
  Store --> Events
  Store --> Updates
  Store --> InboxDB

  Mem --> MemAPI --> Items
  Inbox --> InboxAPI --> InboxDB
  InboxAPI --> Stream
  Menu --> InboxAPI
  Stream --> Inbox
```

---

## 3. 设计原则

| 原则 | 落地方式 |
|---|---|
| 聊天主链路优先 | 记忆快照读取异常降级为空；提取、通知、游标推进全部异步 |
| 读写解耦 | 在线只读快照与台账；离线 worker 负责提取、写入和通知 |
| 缓存安全 | 自动提取不修改 `conversation.memory_snapshot`，新增信息走尾部增量备注 |
| 身份隔离 | 所有表以 `owner_key = user:<id> / guest:<id>` 归属，接口回表校验 |
| 通用通知 | `inbox_messages` 只负责站内消息，不写死“记忆”语义 |
| 实质变化才通知 | 只有新增、更新、新增笔记才产生通知；纯强化/重复不打扰用户 |
| 失败可降级 | 快照、增量、SSE、通知任一失败都不阻断聊天 |

---

## 4. 数据模型

### 4.1 表职责

| 表 | 职责 | 关键字段 |
|---|---|---|
| `memory_settings` | 用户/访客的全局记忆开关 | `owner_key`、`enabled` |
| `memory_items` | 长期记忆本体 | `kind`、`category`、`key`、`text`、`status`、`usage_count` |
| `memory_jobs` | 异步提取任务队列 | `run_id` 唯一、`status`、`priority`、`attempts`、`result` |
| `memory_events` | 变更审计 | `action`、`old_value`、`new_value`、`actor` |
| `memory_updates` | 模型侧增量台账 | `conversation_id`、`run_id`、`memory_id`、`summary`、`seq` |
| `inbox_messages` | 通用站内消息 | `type`、`title`、`payload`、`read_at`、`seq`、`dedupe_key` |
| `conversations` | 会话级快照与增量游标 | `memory_snapshot`、`memory_snapshot_at`、`memory_updates_seen_seq` |

> 项目约定不加数据库外键，下图关系是应用层逻辑关系。

### 4.2 ER 图

```mermaid
erDiagram
  conversations ||--o{ runs : "包含"
  conversations ||--o{ memory_updates : "增量台账"
  runs ||--o{ memory_jobs : "触发提取"
  runs ||--o{ memory_items : "来源"
  memory_items ||--o{ memory_events : "审计"
  memory_items ||--o{ memory_updates : "被记录"
  conversations ||--o{ inbox_messages : "payload 引用"

  conversations {
    string id PK
    string owner_key
    text memory_snapshot
    datetime memory_snapshot_at
    bigint memory_updates_seen_seq
  }

  memory_items {
    string id PK
    string owner_key
    string kind
    string category
    string key
    text text
    float confidence
    int mention_count
    int usage_count
    boolean pinned
    string source_run_id
    datetime last_used_at
    string status
  }

  memory_jobs {
    string id PK
    string owner_key
    string run_id UK
    string conversation_id
    string status
    int priority
    int attempts
    string result
    json stats
  }

  memory_updates {
    string id PK
    string owner_key
    string conversation_id
    string run_id
    string memory_id
    string action
    text summary
    bigint seq
  }

  inbox_messages {
    string id PK
    string owner_key
    string type
    string title
    text body
    json payload
    string dedupe_key
    datetime read_at
    bigint seq
  }
```

### 4.3 卡片与笔记

| 类型 | 用途 | 去重 | 例子 |
|---|---|---|---|
| `card` | 结构化稳定事实 | `(owner_key, category, key)` 且 active 唯一 | “报告统一用中文” |
| `note` | 带背景的事件/决定 | `(owner_key, fingerprint)` 且 active 唯一；文本归一后 sha256 | “正在准备 Onefold 求职演示” |

卡片同键同值只强化 `mention_count`；同键不同值覆盖旧值；笔记命中指纹只强化。软删除使用 `status=deleted`，保留行用于审计。

---

## 5. 写入链路：从一条消息到一条通知

### 5.1 时序

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant API as /api/chat
  participant F as run_finalizer
  participant Q as memory_jobs
  participant W as memory-worker
  participant M as 提取模型
  participant DB as PostgreSQL
  participant S as Inbox SSE

  U->>API: 发送问题
  API->>DB: 保存 Run / Message，流式生成回答
  API->>F: finalize_run(status=done)
  F->>Q: enqueue_memory_job(run_id)
  F-->>U: SSE done（不被提取阻塞）

  W->>Q: claim_memory_job（SKIP LOCKED）
  W->>DB: 读取最近 N 轮 user/assistant
  W->>M: 结构化提取
  M-->>W: cards / notes + source_message_id
  W->>DB: 证据校验与 apply_extraction
  Note over DB: 同一事务写入<br/>memory_items + memory_events<br/>+ memory_updates + inbox_messages
  S->>DB: 按 seq 短轮询
  S-->>U: inbox 事件
```

### 5.2 入队条件

`run_finalizer` 只在 `DONE` 且有 `conversation_id` 时登记任务：

- 全局记忆开关与用户开关都开启
- 登录用户直接登记；访客需达到 `guest_memory_min_rounds`
- 访客有每日提取次数上限，防止清 Cookie 绕过
- 同一 `run_id` 只保留一条任务
- 用户消息命中“记住 / 别忘 / remember”等显式意图时 `priority=10`
- 未配置模型 Key 时直接不入队，避免开发环境堆积任务

### 5.3 提取约束

- 只读取最近 `memory_max_turns` 轮，交给提取器的**只有 user 消息**；assistant/工具内容不进入提取上下文，避免把助手做过的事误记为用户事实
- 提示词只允许提取用户本人的稳定信息（身份/职业/教育/技能/目标/偏好/沟通/习惯/关系/约束/兴趣/长期项目）；明确排除工具调用、Skill 使用、生成文件路径、任务进度/待办、一次性任务请求、对话复述和模型推测
- 已有 active 卡片与笔记都会展示给模型用于去重（笔记不要换说法重复写入）
- 每条候选必须同时提供 `source_message_id` 与 `evidence_quote`；`evidence_quote` 必须能在对应用户消息原文中逐字（仅忽略空白）找到，否则丢弃
- 额外过滤把 Skill 名或 `/workspace/`、`/skills/` 路径硬挂到用户短回复上的候选；`偏好/习惯` 必须来自用户明确长期/重复语义，不能从一次性任务要求推断
- 单轮最多 `memory_extract_max_cards` 张卡片、`memory_extract_max_notes` 条笔记
- 模型输出经过 Pydantic schema 校验；首次不合法会修复重试一次
- 结果状态：`written` / `no_change` / `empty` / `skipped`
- 失败指数退避，最多 `memory_max_attempts` 次；schema 始终不合法直接失败

### 5.4 事务边界

`apply_extraction` 在**同一个数据库事务**中完成：

1. 写入/更新 `memory_items`
2. 写 `memory_events` 审计
3. 追加 `memory_updates` 增量台账
4. 发布 `inbox_messages` 站内消息
5. 统一 commit

任何一步失败，整个事务回滚，worker 进入重试。这保证“记忆写了但没有通知”“通知有了但记忆没写”不会出现。

消息去重键为 `memory_job:<job_id>`（缺失时退化为 `run_id`）。`dedupe_key` 配合部分唯一索引，worker 重试不会重复弹窗。

---

## 6. 读取链路：快照 + 增量

### 6.1 时序

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant API as /api/chat
  participant S as memory_context
  participant DB as PostgreSQL
  participant A as Agent Runtime

  U->>API: 提问
  API->>S: get_chat_memory_snapshot(conversation)
  alt 首次进入会话
    S->>DB: load_memory_context 生成快照
    S->>DB: 条件更新 memory_snapshot
    Note over S,DB: 并发首写只允许一个成功，<br/>后到者读取已提交快照
  else 已有快照
    S-->>API: 直接返回冻结快照
  end
  API->>DB: pending_memory_updates(seen_seq)
  DB-->>API: 尾部增量文本 + 最高 seq
  API->>A: build_messages(snapshot, delta)
  A-->>U: 流式回答
  API->>DB: finalize 后仅在 DONE 推进游标
```

### 6.2 快照生成

`load_memory_context` 的选择与排序：

| 步骤 | 规则 |
|---|---|
| 卡片 | 按 `card_score` 降序；同类最多 4 张；总数最多 `memory_cards_max` |
| 笔记 | 必须与当前问题相关（`relevance > 0`），最多 `memory_notes_max` 条 |
| 预算 | 按 4 字符≈1 token 估算，超预算先丢笔记，再丢低分卡片 |
| 使用统计 | 实际注入的条目 `usage_count + 1`，更新 `last_used_at` |

打分权重：

- 卡片：置顶 0.30 + 置信度 0.20 + 新近 0.15 + 提及次数 0.20 + 使用次数 0.15
- 笔记：相关度 0.50 + 置信度 0.15 + 新近 0.10 + 提及次数 0.15 + 使用次数 0.10

### 6.3 上下文位置

```text
静态 system（人设 / 安全 / 工具规则）
→ 历史轮次
→ skill 备注
→ user_memory 快照
→ document_refs 文档参考
→ memory_update 增量备注
→ 当前用户问题
→ Agent 状态栏
```

`memory_update` 放在文档之后、当前问题之前，属于每轮可变的尾部后缀，不污染稳定前缀。

### 6.4 `memory_search` 补充通道

系统提示里已有快照，但模型仍可通过 `memory_search` 查 live `memory_items`：

- 关键词 + 中文二元组 + 类目/置信度/新近/提及/使用权重
- 当前是轻量词法检索，后续可替换为 pgvector hybrid
- 被召回条目同样增加 `usage_count`

---

## 7. 缓存安全设计

### 7.1 核心矛盾

如果把新记忆直接塞进 `memory_snapshot`，每轮前缀都会变化，prompt 前缀缓存失效，成本和延迟都会上升。

### 7.2 解决方式

```mermaid
flowchart TB
  Static["静态 system"] --> Prefix["稳定前缀：可命中前缀缓存"]
  History["历史轮次"] --> Prefix
  Snapshot["会话冻结快照 memory_snapshot"] --> Prefix
  Prefix --> Request["模型请求"]
  Delta["尾部 memory_update 增量"] --> Request
  Query["当前问题"] --> Request

  Worker["自动提取 worker"] -.->|"不修改快照"| Snapshot
  Worker --> Ledger[("memory_updates")] --> Delta
  Cursor["memory_updates_seen_seq"] --> Delta

  Edit["用户手动编辑 / 删除 / 开关"] --> Invalidate["invalidate_memory_snapshots"]
  Invalidate -.->|"用户显式操作，下次重建"| Snapshot
```

不变式：

1. 自动提取只写 `memory_updates`，绝不改已生成的 `memory_snapshot`
2. `memory_updates_seen_seq` 只推进，不回退
3. 只有本轮 Run 为 `DONE` 才推进游标；失败/取消的轮次下轮仍会看到增量
4. 用户显式编辑/删除/切换全局开关时，允许让快照失效并重建（这是一次显式的缓存代价）
5. 增量最多取最近 `memory_delta_max_items` 条、`memory_delta_max_chars` 字符；更早的变更提示“另有 N 条”

---

## 8. 通用消息盒子与 SSE

### 8.1 通用消息模型

`inbox_messages` 是通用站内消息表，不绑定记忆：

- `type`：消息类型，首期为 `memory.extracted`
- `payload`：业务自定义 JSON，记忆消息包含 `conversation_id`、`run_id`、`items`、`memory_ids`
- `read_at`：未读唯一真源
- `seq`：自增游标，供 SSE 增量补发
- `dedupe_key`：业务幂等键

前端通过 `inboxKinds` 类型注册表决定图标、标签和跳转目标；未知类型回退为“系统消息”。

### 8.2 SSE 设计

```mermaid
sequenceDiagram
  autonumber
  participant FE as InboxProvider
  participant API as /api/inbox/stream
  participant DB as PostgreSQL
  participant Card as PopupCard

  FE->>API: GET /stream?after=cursor
  API-->>FE: ready {cursor, unread}
  loop 每 1s / 空闲 2s
    API->>DB: events_after(owner, cursor)
    DB-->>API: 新消息或空
  end
  API-->>FE: inbox {seq, message}
  FE->>FE: 合并列表、未读 +1
  alt 不在 /inbox 且页面可见
    FE->>Card: 弹出 8 秒卡片
  end
  Card-->>FE: 自动关闭（不标记已读）
  FE->>API: 点击查看 → POST /read
```

关键参数：

| 参数 | 默认 | 说明 |
|---|---|---|
| `inbox_poll_s` | 1.0s | 活跃时短轮询间隔 |
| `inbox_idle_poll_s` | 2.0s | 空闲时降频 |
| `inbox_stream_timeout_s` | 1800s | 单连接最长 30 分钟 |
| `inbox_replay_limit` | 50 | 单次补发上限，超出发 `resync` |
| 心跳 | 15s | 注释帧保活 |
| 重鉴权 | 5min | 身份变化/过期立即断开 |

设计取舍：首期使用“服务端 DB 短轮询 + SSE”，不引入 `LISTEN/NOTIFY`。实现简单、可重连、连接不长期占用 DB session；代价是有 1–2 秒延迟和周期性查询。

### 8.3 前端交互规则

- 页面进入 `/inbox` 不自动全部已读
- 点击消息项才标记该条已读
- 右上角弹窗 8 秒自动关闭，关闭不等于已读
- 点击弹窗：标记已读，跳转记忆中心并聚焦相关记忆
- 头像菜单展示未读角标；`/inbox` 直接刷新时等待身份就绪后再 hydrate
- 类型跳转目标示例：`memory.extracted → /memory?focus=<memory_ids>&inbox=<message_id>`

---

## 9. 记忆管理（记忆中心）

### 9.1 后端接口

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/api/memory` | 当前身份的有效记忆，按 cards / notes 分组 |
| PATCH | `/api/memory/settings` | 全局开关 |
| PATCH | `/api/memory/{id}` | 编辑 `text` / `value` / `pinned` |
| DELETE | `/api/memory/{id}` | 单条软删除 |
| DELETE | `/api/memory` | 清空当前身份全部记忆 |

所有写操作完成后调用 `invalidate_memory_snapshots(owner_key)`，让下一轮重建快照。

### 9.2 前端展示

- 统计：全部记忆、卡片、笔记、累计被采用（均来自真实字段）
- 筛选：本地搜索、类型、排序、6 大分类桶 + 细分分类
- 详情：分类、类型、被采用次数、被提及次数、置信度、创建/更新时间、最近采用、来源会话
- 编辑：仅正文可改并真实保存；分类/类型后端暂不支持修改
- 去 mock：引用记录、单条启停等无后端能力的字段已移除，不再展示示例数据

### 9.3 身份与访客迁移

- 登录用户：`user:<id>`
- 访客：`guest:<guest_id>`
- 注册时 `adopt_guest` 将记忆、任务、审计、增量台账、消息盒子统一迁移到 `user:<id>`
- 所有查询都带 `owner_key`，越权 id 按不存在处理

---

## 10. 任务状态与运维

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> running: claim_memory_job
  running --> done: finish(written/no_change/empty/skipped)
  running --> pending: fail 且 attempts 未达上限
  running --> failed: attempts 达到上限 或 schema 不可修复
  running --> pending: requeue_stale(超过 10 分钟)
  done --> [*]
  failed --> [*]
```

- 抢单用 `FOR UPDATE SKIP LOCKED`，多 worker 不重复消费
- `locked_at` 超过 10 分钟的任务会被回收
- `memory_events.actor` 区分 `worker` 与 `user`
- `memory_updates` 保留 30 天，worker 每小时清理一次
- 日志中只记录任务 id、owner_key、结果和错误，不记录模型 Key

---

## 11. 关键配置

| 配置 | 默认 | 说明 |
|---|---|---|
| `memory_enabled` | true | 记忆总开关 |
| `memory_worker_concurrency` | 2 | worker 进程内并发数 |
| `memory_max_turns` | 10 | 提取时最多回看轮数 |
| `memory_extract_max_cards` | 3 | 单轮最多卡片 |
| `memory_extract_max_notes` | 2 | 单轮最多笔记 |
| `memory_cards_max` | 20 | 注入卡片上限 |
| `memory_notes_max` | 5 | 注入笔记上限 |
| `context_memory` | 1000 | 记忆 token 预算（按 4 字符估算） |
| `guest_memory_min_rounds` | 3 | 访客开始提取的轮次门槛 |
| `guest_memory_daily_limit` | 4 | 访客每日提取上限 |
| `memory_delta_max_items` | 10 | 尾部增量最多条数 |
| `memory_delta_max_chars` | 2000 | 尾部增量字符预算 |
| `memory_delta_retention_days` | 30 | 增量台账保留天数 |

---

## 12. 失败与降级

| 故障 | 行为 |
|---|---|
| 记忆快照读取异常 | `get_chat_memory_snapshot` 捕获并返回空串，聊天继续 |
| 增量读取异常 | `chat.py` 降级为无增量，聊天继续 |
| 游标推进失败 | 记日志，下轮重复注入同批增量（不丢信息） |
| 提取模型失败 | 任务退避重试，最多 3 次；不影响已返回回答 |
| 通知写入失败 | 与记忆写入同事务回滚，worker 重试后重新生成 |
| SSE 断线 | 前端 1s 起步指数退避至 30s；重连后按 cursor 补发 |
| 重复消息 | `dedupe_key` + 部分唯一索引保证幂等 |

---

## 13. 当前限制与后续规划

### P1

- 手动编辑目前会让快照失效；后续可改为“手动变更也写增量台账”，减少缓存损失
- 单条记忆启用/停用
- 新增记忆、导入/导出
- 服务端分页、搜索与筛选
- 引用明细（哪一轮、哪条消息具体用了哪条记忆）；当前只有累计 `usage_count`
- `inbox_messages` 的过期清理策略
- 访客记忆 TTL 定时清理（配置与索引已预留，尚无独立清理任务）

### P2

- `LISTEN/NOTIFY` 替代 DB 短轮询（当前单副本、低延迟要求不高，暂不引入）
- pgvector / 混合检索替换当前关键词记忆检索
- 消息偏好与免打扰设置
- 更多消息类型接入通用 inbox（文档解析完成、系统公告、配额提醒等）

---

## 14. 代码地图

| 层 | 文件 |
|---|---|
| 数据模型 | `backend/app/models/memory.py`、`backend/app/models/inbox.py`、`backend/app/models/chat.py` |
| 记忆服务 | `backend/app/services/memory/*.py`，门面 `memory/__init__.py` |
| 提取 worker | `backend/app/workers/memory.py`、`memory_extract.py`、`memory_schema.py` |
| 对话入口 | `backend/app/api/chat/chat.py`、`backend/app/agent/context/context.py` |
| 收尾/游标 | `backend/app/services/runs/run_finalizer.py` |
| 记忆 API | `backend/app/api/memory/memory.py` |
| 消息盒子 API | `backend/app/api/inbox/inbox.py`、`stream.py` |
| 迁移 | `backend/migrations/versions/c2d3e4f5a6b7_inbox_and_memory_updates.py` |
| 前端记忆 | `frontend/src/pages/Memory.tsx`、`components/memory/`、`hooks/useMemory.ts` |
| 前端消息 | `frontend/src/pages/Inbox.tsx`、`store/inbox.ts`、`hooks/useInboxStream.ts`、`context/InboxProvider.tsx` |
| 测试 | `backend/tests/test_memory_*.py`、`test_inbox.py`、`test_run_finalizer.py` |
