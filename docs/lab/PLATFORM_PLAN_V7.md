# 归一 · Onefold 平台规划 v7（架构 + 四阶段执行详情）

- 版本：v7
- 日期：2026-11-29
- 状态：**待评审**。本文是设计文档，不表示任何功能已实现或已验证。
- 来源：在与 `docs/ONEFOLD_PLAN_V3_AUDIT.md`（外部审计）对照后修订。v7 相对早期版本的主要变化：补齐架构图与阶段级执行清单；修正"游客不能上传文档"的错误结论；采纳审计关于 `/live` 轮询矛盾、家人误授 admin、capability 必须后端强制三条修正。
- 阅读顺序建议：先看第 1–4 节（架构与数据流），再看第 7 节（要做什么），最后看第 8–10 节（怎么取舍与怎么执行）。

---

## 0. 背景与目标

### 0.1 项目定位

Onefold 是一个已上线的自托管 AI Agent 平台（`mindbase.ink`），当前具备流式对话、工具调用、文档 RAG、长期记忆、账号与访客配额。作者背景为前端工程师转型 AI 应用工程师，本项目同时承担**个人日常使用**与**求职作品集**双重作用。

### 0.2 四周唯一主目标

> 做一个"运行过程可解释、结论有出处、配置可比较"的个人研究 Agent。

价值感不来自"能聊天"，而来自**看得见 Agent 怎么做到的**。因此 Trace 与引用是展示主体，不是后台附属功能。

### 0.3 验收（缺一不可）

1. 普通 member 无法无限消耗模型；全站有日总量保险丝；游客上传有日限与 IP 兜底。
2. 任取一条新 Run，能说明本轮**实际生效**的配置（模型 / 工具 / 预算 / prompt 版本）。
3. 任取一条文档问答，能看到检索、工具、耗时、Token、**可点击的引用**，刷新后仍在。
4. 未登录访客在落地页 30 秒内看懂 Agent 怎么工作，并验证一条来源。
5. 同一任务集用两份配置各跑一次，能说清哪份更好、代价是什么、为什么采用。
6. `pytest` 全绿；`tsc --noEmit` 零错误；`npm run build` 通过；Alembic 在 head；SSE 七类事件名与 payload 不变。

### 0.4 明确不做 / 推迟

邀请码表、家人独立产品层、双域名、实时 live trace、Skill 网页导入、工具注册表拆包、物理删除状态机、Web Spec 编辑器、完整录制回放、评测建表、多 Agent、MCP 生态、多租户计费。

---

## 1. 现状架构（as-is）

```text
┌──────────────────────────── 浏览器（React 19 + Vite）────────────────────────────┐
│ 路由  /  /chat  /documents  /memory  /skills  /admin  /login                      │
│ 请求层 lib/{http,sse,chat,documents,memory,auth,admin}                            │
│ 状态   store/workspace（zustand） + context/{Auth,Theme,Toast}                    │
└──────────────────────────────────┬───────────────────────────────────────────────┘
                                   │ HTTPS · SSE · HttpOnly Cookie(guest_id / access_token)
                        ┌──────────▼──────────┐
                        │ Caddy               │ TLS · 反代 · flush_interval -1（SSE 不缓冲）
                        └──────────┬──────────┘
┌──────────────────────────────────▼────────────────── FastAPI ──────────────────────┐
│ api/      41 条路由：auth chat conversations documents knowledge memory skills     │
│           admin mcp visits                                                         │
│ 鉴权      deps.current_principal → Principal(owner_key, role, lock_key)            │
├────────────────────────────────────────────────────────────────────────────────────┤
│ services/ 并发闸(身份锁 + GLOBAL_SEM=8) · 配额 · 历史(分轮/压缩/回放) · 记忆(提取/注入)│
│           文档(上传/索引队列) · 知识库 · LLM 客户端 · 工具审计 · 邮件               │
├────────────────────────────────────────────────────────────────────────────────────┤
│ agent/    context.build_messages（system+history+rag+memory+query）                │
│           runtime.AgentRuntime（手写 ReAct，≤agent_max_steps，末步强制收尾）        │
│           tools（模块级 _SPECS + execute() 内 if/elif）                            │
├────────────────────────────────────────────────────────────────────────────────────┤
│ rag/      parse → chunk → embed → index → retrieve（词法+pgvector+BM25+RRF+rerank） │
├────────────────────────────────────────────────────────────────────────────────────┤
│ models/   21 张表，无外键（account / chat / document / memory）                     │
└───────────────┬────────────────────────────────────────────────┬───────────────────┘
                │                                                │
    ┌───────────▼────────────┐                    ┌──────────────▼──────────────────┐
    │ PostgreSQL 16+pgvector │                    │ worker ×2（独立进程，SKIP LOCKED）│
    │ conversations runs      │                    │ app.workers.memory              │
    │ messages tool_calls     │                    │ app.workers.document_index      │
    │ documents chunks ...    │                    │ 共用 runner.run_worker_process   │
    └────────────────────────┘                    └─────────────────────────────────┘
                │
    ┌───────────▼──────────────────────────────────────────────────────────────────┐
    │ 外部服务：DeepSeek（chat / web_search / fetch_url） · OpenRouter（embed/rerank）│
    │           SMTP（验证码）                                                      │
    └──────────────────────────────────────────────────────────────────────────────┘
```

### 1.1 已确认的现状缺口

| 缺口 | 证据 |
|---|---|
| 一轮运行没有配置快照 | `runs` 只有 status/tokens/cost；`tokens_in/out/cost` 从未被写入（只在后台被读） |
| 工具靠代码分支扩展 | `agent/tools.py` 的 `_SPECS` + `execute()` 里的 `if/elif` |
| Skill 未接线 | `build_messages(skill_text=...)` 参数从未被传入 |
| 引用半成品 | 前端 `lib/sse.ts` 已有 `case "citation"`，后端从未发出该事件 |
| 无运行观测 | 无 traces 表、无评测、无导出、无物理删除 |
| 权限只按角色硬判 | 无 capability 层；游客上传已开放（`guest_docs_max=10`）但无日限 |
| 注册完全开放 | 任何人填邮箱即成为 member，且 member 聊天不限轮次 |

---

## 2. 目标架构（to-be）

新增块用 ★ 标注，改造块用 ▲ 标注，其余不动。

```text
┌──────────────────────────── 浏览器 ────────────────────────────────────────────────┐
│ 展示界面  /（Landing + ★TraceSection 剖面图）                                        │
│ 工作界面  /chat /documents /memory /skills /login                                  │
│ ★实验界面 /lab（Run 列表 · Trace 摘要/时间线 · Spec 卡片）                          │
│ 前端新增：lib/{lab,export}.ts · hooks/useLabRuns.ts · ★CitationBadge/★SourcePanel   │
│ 入口渲染改为按 capabilities 数组（后端下发），不再散判 role                         │
└──────────────────────────────────┬────────────────────────────────────────────────┘
                    ┌──────────────▼──────────────┐
                    │ Caddy（配置不变）           │
                    └──────────────┬──────────────┘
┌──────────────────────────────────▼────────────────── FastAPI ─────────────────────┐
│ ★app/capabilities.py   Capability 枚举 + has_capability + require_capability 依赖  │
│ ★api/lab.py            GET /lab/runs · /lab/runs/{id}/trace · /lab/runs/{id}/context│
│ ★api/export.py         GET /me/data/summary · GET /me/export（流式 ZIP）            │
│ ▲api/chat.py           锁内配额判定 + resolve_run_spec + 快照落库 + 错误码          │
│ ▲api/documents.py      游客日限/单文件限制/IP 兜底 + source_ip                      │
│ ▲api/auth.py           /me 返回 capabilities                                       │
├────────────────────────────────────────────────────────────────────────────────────┤
│ services/                                                                          │
│   ★quota.rounds_today / docs_today / docs_today_by_ip（Asia/Shanghai 自然日）       │
│   ★specs_seed（内置 default / member / demo 三份预设）                              │
│   ★export（流式 ZIP：manifest + conversations + memories + 原件）                   │
│   ★citations（解析 [cN] → 校验 → 结构化）                                           │
│   ★trace_store（一次性落库，失败只记日志）                                          │
│   ▲run_store（create_run 带 spec 快照；写 usage）                                   │
│   ▲run_finalizer（+trace 落库；评测路径可关记忆投递与压缩）                          │
├────────────────────────────────────────────────────────────────────────────────────┤
│ agent/                                                                             │
│   ★spec.py     RunSpec / resolve_run_spec / 哈希 / 序列化（唯一"配置→生效"入口）     │
│   ▲context.py  build_messages 接受 spec.budgets；RAG 块编号 [c1..cN]                │
│   ▲runtime.py  只消费 spec；产出 ★trace 缓冲；done 前发 citation                   │
│   ▲tools.py    + specs_for(names) 过滤（execute 的 if/elif 保留）                   │
│   ★trace.py    采集器（context/retrieval/model/tool/fallback）                      │
├────────────────────────────────────────────────────────────────────────────────────┤
│ rag/  不变（retrieve 已返回 chunk_id/document_id/filename/page/heading_path 足够引用）│
├────────────────────────────────────────────────────────────────────────────────────┤
│ models/  ▲runs(+spec_json,spec_id,pricing_version)  ▲messages(+citations_json)      │
│          ▲documents(+source_ip)  ★specs  ★traces                                   │
└───────────────┬──────────────────────────────────────────────┬─────────────────────┘
                │                                              │
       PostgreSQL 16+pgvector                        worker ×2（不变）
                │
   外部：DeepSeek / OpenRouter / SMTP（不变）
```

---

## 3. 架构不变量

任何改动都必须满足这五条：

1. **增强能力失败不阻断聊天**：RAG / rerank / 工具 / 记忆 / trace / 引用全部降级。
2. **工具调用与 tool 行成组**：assistant(tool_calls) 与紧随的 tool 消息必须配对，否则上游 400。
3. **SSE 事件名与 payload 不变**：`queue / meta / token / tool_call / tool_result / citation / done / error`。
4. **归属只用 `owner_key`**（`user:<id>` / `guest:<id>`），越权判断回表查询，不信 token 字段。
5. **无外键；改列必走 Alembic；单文件 ≤200 行、React 组件 ≤120 行。**

---

## 4. 一轮对话的数据流（to-be）

```text
POST /api/chat {message, conversation_id?}
  │
  ├─ ① 身份锁（同 owner 串行）
  ├─ ② 身份锁内判定配额：guest 20 轮累计 / member 30 轮/天 / admin+ 不限
  │      失败 → 403 {code: quota_exceeded | daily_quota_exceeded}
  ├─ ③ 全局信号量（8，60s 排队超时）→ 失败 → error(queue_timeout)
  │
  ├─ ④ resolve_run_spec(principal) → RunSpec（按身份取预设，demo 限制工具与步数）
  │      └─ 建 conversation / run，把 Effective Spec 冻结进 runs.spec_json
  │
  ├─ ⑤ 组装上下文
  │      history（按轮截断）+ memory 快照 + retrieve() → chunks
  │      └─ RAG 块编号 [c1..cN]，标签含文件名与页码
  │      └─ ★trace(context)：各段 token 数与 chunk 计数
  │
  ├─ ⑥ ReAct 循环（≤spec.max_steps，末步不下发 tools）
  │      ├─ 调模型 → token 流 → SSE token
  │      │    └─ ★trace(model)：耗时 / tokens / 是否带 tools
  │      ├─ 有 tool_calls → SSE tool_call → execute()（超时/异常降级）
  │      │    ├─ 成功/失败都回填 tool 消息（成组不变式）
  │      │    ├─ SSE tool_result
  │      │    └─ ★trace(tool) + 失败时的 ★trace(fallback)
  │      └─ 检索/RAG 降级同样写 ★trace(fallback)
  │
  ├─ ⑦ 收尾
  │      ├─ 解析正文 [cN] → 校验存在性 → 无效标 invalid（不改写正文）
  │      ├─ SSE citation（done 之前一次性下发）
  │      └─ SSE done
  │
  └─ ⑧ finalize（全部容错，失败不影响已返回回答）
         ├─ messages（含 citations_json）
         ├─ tool_calls（审计摘要）
         ├─ ★traces（一次性落库）
         ├─ ▲runs（tokens_in/out、cost、pricing_version、status）
         └─ 记忆任务入队 / 历史压缩调度
```

前端拿到 `done` 后：`GET /api/lab/runs/{id}/trace` 渲染摘要与时间线。**运行中不轮询**——运行中的状态继续用现有 `tool_call` / `tool_result` SSE 展示。

---

## 5. 能力矩阵

| 能力 | guest | member | admin | superadmin |
|---|---|---|---|---|
| 对话 | 20 轮累计 | 30 轮/天 | 不限 | 不限 |
| 公共库读 | ✓ | ✓ | ✓ | ✓ |
| 上传文档 | ✓ 2 篇/天（总量 10，7 天过期，≤8MB，IP 兜底 6 篇/天） | ✓ 20 份 | ✓ | ✓ |
| 长期记忆 | ✓（≥3 轮起） | ✓ | ✓ | ✓ |
| 后台用户信息 | ✗ | ✗ | ✓ | ✓ |
| Lab 查看 trace | ✗ | ✗ | ✓ | ✓ |
| spec 编辑 | ✗ | ✗ | ✗ | ✓ |
| 数据可查看 / 导出 | 自己 | 自己 | 自己 | 全部 |
| `quota_exempt` | ✗ | ✗ | ✓ | ✓ |

补充：`quota_exempt` 是独立能力（家人未来用 `member + quota_exempt`，不授 admin）；`trace_all` 仅 superadmin；游客上传另有 IP 兜底，防止清 Cookie 换身份绕过。

---

## 6. 数据模型变更总览

| 阶段 | 表 / 列 | 说明 |
|---|---|---|
| W1 | `runs.spec_json` / `spec_id` / `pricing_version` | 运行快照与成本口径 |
| W1 | `documents.source_ip` | 游客上传 IP 兜底 |
| W1 | 新表 `specs(id, name, version, spec_json, is_preset, created_at)` | 唯一索引 `(name, version)` |
| W2 | 新表 `traces(id, run_id, step, kind, name, started_at, elapsed_ms, tokens_in, tokens_out, cost, error, visibility, meta_json)` | 索引 `(run_id, step)` |
| W2 | `messages.citations_json` | 引用持久化 |

不新建评测表：W4 结果存 JSON 文件。

---

## 7. 四阶段执行详情

原则：每阶段内**后端先跑通再动前端**；每个功能按「迁移 → 模型 → service → API → 测试 → 前端」推进；阶段开始前先确认清单。

### 7.1 W1 · 安全开放 + 运行快照 + 可导出（5.5 天）

#### W1-1 环境与基线（0.5 天）
- 建 `backend/.venv`（Python 3.12，用 `PYENV_VERSION` 前缀避免改动仓库内 `.python-version`）、装依赖、`alembic upgrade head`、`pytest -q` 基线。
- 验收：现有 33 个用例全绿；`alembic current` 在 head。

#### W1-2 配额与错误码（1 天）
- `config.py`：`member_daily_rounds=30`、`global_daily_rounds=300`、`guest_docs_per_day=2`、`guest_docs_ip_per_day=6`、`guest_max_upload_mb=8`。
- `services/quota.py`：`rounds_today(owner_key)`、`docs_today(owner_key)`、`docs_today_by_ip(ip)`，统一 UTC ↔ Asia/Shanghai 换算。
- `api/chat.py`：配额判定移入身份锁内、建 run 之前；403 带 `code`；游客原文案含"注册"保持不变。
- `api/documents.py`：游客单文件大小 → 日限（账号）→ 日限（IP）三段校验；游客行写 `source_ip`。
- 测试：`test_quota_daily.py`、`test_guest_docs.py`。
- 验收：member 第 31 轮被拒；游客第 3 篇被拒；清 Cookie 换身份仍受 IP 限；跨日复位。

#### W1-3 capability 后端强制（0.5 天）
- 新建 `app/capabilities.py`（`Capability` 枚举、`has_capability`、`require_capability`）。
- `api/auth.py`：`/me` 返回 `capabilities` 数组。
- `api/admin.py`、`api/memory.py`、`api/documents.py` 挂依赖；W3 的 `api/lab.py` 同样。
- 测试：`test_capabilities.py`。
- 验收：member 直接调后台接口返回 403，而不是仅前端隐藏。

#### W1-4 Effective Spec 与快照（1.5 天）
- 新建 `agent/spec.py`：`RunSpec`、`from_settings()`、`resolve_run_spec(principal, invocation_source, requested_spec_id=None)`、`to_json/from_json`、`system_prompt_hash`。
- `agent/spec.py` 的 spec 结构：

```json
{
  "version": 1,
  "model": "deepseek-flash",
  "temperature": 0.7,
  "system_prompt_id": "default",
  "system_prompt_version": 1,
  "system_prompt_hash": "sha256:...",
  "tools": ["web_search", "fetch_url"],
  "skills": [],
  "retrieval": {"enabled": true, "top_k": 5, "rerank": false},
  "memory": {"enabled": true},
  "budgets": {"history": 8000, "rag": 4000, "memory": 1000, "tool_result": 6000, "full_runs": 2},
  "max_steps": 10,
  "tool_mode": "live"
}
```

- 策略剔除要记录：原始 spec 申请 3 个工具、权限只给 2 个时，快照写最终 2 个，并在 `excluded` 里写排除原因。
- `agent/tools.py`：`specs_for(names)` 过滤（`execute()` 的 if/elif 不动）。
- `agent/context.py`：`build_messages(..., spec)` 使用 `spec.budgets`。
- `agent/runtime.py`：删掉对 `settings.agent_max_steps / search_enabled / rag_enabled / rerank_enabled / context_*` 的直接读取。
- `services/specs_seed.py`：写入 `default` / `member` / `demo` 三份预设。
- `services/run_store.py`：`create_run(..., spec)`。
- `models/chat.py` + 迁移 revision 1。
- 测试：`test_spec_snapshot.py`。
- 验收：任取一条新 Run 能读出模型/工具/预算/prompt 版本；`demo` spec 只有 `web_search` 且 `max_steps=3`；旧 Run（`spec_json IS NULL`）所有读取点降级为"未记录"。

#### W1-5 数据可查看 + 可导出（1 天）
- 新建 `services/export.py`（流式 ZIP，不整包进内存）+ `api/export.py`。
- `GET /api/me/data/summary`、`GET /api/me/export`。
- 测试：`test_export.py`。
- 验收：ZIP 内含 `manifest.json`、`conversations.json`、`memories.json`、`documents/` 原件；游客可导出自己的 temp 文档。

#### W1-6 回归与验收（0.5 天）
- 全量 `pytest`；真实对话（游客 / 成员各一次）。

### 7.2 W2 · Trace + 引用闭环（5 天，风险最高）

#### W2-1 traces 表与模型（0.5 天）
- `models/trace.py` + 迁移 revision 2（含 `messages.citations_json`）。

#### W2-2 trace 采集（1.5 天）
- 新建 `agent/trace.py`：采集器（`context` / `retrieval` / `model` / `tool` / `fallback`）。
- `agent/runtime.py`：埋点，只写内存缓冲。
- 新建 `services/trace_store.py`：一次性落库；由 `run_finalizer` 调用。
- 测试：`test_trace.py`。

#### W2-3 usage 真实写入（0.5 天）
- `services/llm.py`：`stream_options={"include_usage": True}`；上游不给则用 `estimate_tokens` 兜底并标 `estimated`。
- `services/run_store.py`：写 `runs.tokens_in/tokens_out/cost/pricing_version`。

#### W2-4 引用编号与 prompt（0.5 天）
- `agent/context.py`：RAG 块编号 `[c1..cN]`，标签含文件名与页码。
- `agent/context.py` 的 system prompt：要求标注编号；无资料不得编造编号。

#### W2-5 引用解析、SSE、持久化（1.5 天）
- 新建 `services/citations.py`：解析 `[cN]`、校验存在性、标记无效（不改写正文）。
- `agent/runtime.py`：`done` 之前发一个 `citation` 事件。
- `services/run_store.py`：写 `messages.citations_json`。
- `services/message_reader.py`：历史还原引用。
- 测试：`test_citations.py`。

#### W2-6 前端引用展示（1 天）
- `components/chat/CitationBadge.tsx`、`components/chat/SourcePanel.tsx`；`SourceInspector` 接真实来源。
- `lib/chat.ts` 只增 `citations` 字段，不改既有折叠结构。

#### W2-7 权限与回归（0.5 天）
- trace 可见性：guest 不可见、member 只看自己、admin 默认只看自己、superadmin 全部；越权一律 404。
- 测试：`test_trace_access.py`；全量 `pytest`。
- 验收：一轮文档问答能回答五个问题（用了什么上下文 / 检索了什么 / 调了什么工具 / 几步多久多少 token / 引用了哪些真实资料）；刷新后引用仍在。

### 7.3 W3 · Lab 与公开演示（5 天）

#### W3-1 Lab API（1 天）
- 新建 `api/lab.py`：`/runs`、`/runs/{id}/trace`、`/runs/{id}/context`（system 只回 hash + 长度，不返回全文）。
- 测试：`test_lab_api.py`。

#### W3-2 Lab 页面（1.5 天）
- `pages/Lab.tsx` + `components/lab/{RunList,TraceSummary,TraceTimeline,BudgetBar,SpecCard}.tsx` + `lib/lab.ts` + `hooks/useLabRuns.ts`。
- `App.tsx` 加 `/lab`；`SideNav` 按 capability 显示（导航项抽常量数组，守 105 行上限）。
- 展示分两层半：摘要层 + 时间线层做完整；工程详情层折叠为键值表。
- 内部 kind 映射为自然语言：`context`→准备上下文、`retrieval`→检索知识、`tool`→使用工具、`model`→分析并生成回答、`fallback`→能力降级。

#### W3-3 静态 Demo（1 天）
- 本地跑 3 次不同 spec → 导出 trace → 脱敏（去个人记忆、system prompt 全文、用户标识、敏感 URL）→ 存 `frontend/public/demo/`。

#### W3-4 落地页剖面（0.5 天）
- `components/landing/TraceSection.tsx`：三列并排（无工具 / 单次搜索 / 搜索+抓取），每列仅步数、耗时、token、成本、一行摘要、人工判定；点开看单步。

#### W3-5 视觉与录屏（1 天）
- 亮暗各截图、键盘 Tab 焦序检查、60 秒录屏脚本。

### 7.4 W4 · 最小评测与材料（5 天）

#### W4-1 任务集（1 天）
- `app/evals/tasks/` 10 个任务，按五项承诺各 2 个：

| 承诺 | 评测重点 | 任务数 |
|---|---|---:|
| 该查资料时会查 | 检索 / 工具选择 | 2 |
| 不该查时不乱查 | 工具克制 | 2 |
| 结论有来源 | 引用有效性 / 覆盖率 | 2 |
| 能用个人背景 | 记忆召回与隔离 | 2 |
| 增强失败仍能答 | 降级可靠性 | 2 |

题目与作者一起定。

#### W4-2 评测 runner（1.5 天）
- `app/evals/run.py`：CLI `python -m app.evals.run --suite baseline --spec <name>`；专用 eval owner + 专用 Run；不投记忆任务、不触发压缩；正常写 trace。
- `app/evals/assertions.py`：`contains / not_contains / regex / max_steps / used_tools / min_citations / latency_max_ms`。
- 结果写 `data/evals/<timestamp>.json`；LLM judge 单列，不混入总分。

#### W4-3 A/B 跑批与失败分析（1 天）
- 单变量：先写假设，再跑基线 vs 候选，保留失败样例；成本为估算值时声明仅同口径相对比较。

#### W4-4 材料（1 天）
- `docs/lab/COMPARISON_2026-12.md`（对比报告）、README 顶部补项目地址与"从这里看运行过程"、`index.html` 补 `description` 与 `og:title/og:description`（不杜撰图片）。

#### W4-5 回归（0.5 天）
- 全量 `pytest`、`tsc --noEmit`、`npm run build`；真实回归：游客 20 轮、配额回滚、历史回放、记忆注入、文档 RAG。

---

## 8. 超期裁剪顺序（从后往前）

1. 引用的语义校验（保留编号存在性校验）
2. Trace 工程详情层（只留摘要 + 时间线）
3. 静态 Demo 第 3 份（只留 2 种配置）
4. `/lab` 的 Run 列表筛选
5. 数据导出推迟到 W4 末

**不可砍**：W1 配额（含游客上传日限与 IP 兜底）、capability、Effective Spec 快照、Trace 落库、引用编号与持久化、10 任务评测。

---

## 9. 执行方式

- **阶段开始前**：先出该阶段的文件级清单与该阶段验收命令，经作者确认后才动代码。
- **每天结束**：一个小 commit（`feat` / `fix` / `test` / `docs` 按域拆），附三句话：做了什么、验证了什么、明天做什么。
- **阶段结束**：跑验收、贴实际输出、给截图；确认后才进下一阶段。
- **需要作者授权**：生产环境任何操作（改 `.env`、重启容器、清库）、数据模型字段定稿、范围变更、阶段验收不通过时的取舍。
- **不做**：未跑测试声称完成；擅自放宽断言；擅自扩范围；改已冻结的 UI（除 W2 引用角标、W3 落地页剖面两处例外）。
- **提交纪律**：改列必走 Alembic 且单独提交；不提交 `.env` / `data/` / `dist`；单提交可独立回滚。

---

## 10. 风险哨兵

1. W2 第 7–8 天引用链未跑通 → 当天上报，不等周末。
2. 同一问题连续两次修不好 → 停下来摊开，不闷头试。
3. 实际进度落后 ≥1 天 → 立刻按第 8 节裁剪。

### 10.1 已知风险与处理

| 项 | 处理 |
|---|---|
| W2 是最高风险周 | 每天结束检查 Trace 与引用能否独立交付；引用校验可降级 |
| 游客身份可清 Cookie | IP 兜底 + 单文件 8MB + 2 篇/天 + 总量 10，最坏成本有上界 |
| 游客上传触发 embedding 成本 | 由 `guest_docs_per_day / guest_docs_ip_per_day / guest_max_upload_mb` 三重限制 |
| 上游 usage 不可用 | 估算兜底并标 `estimated`，成本只做相对比较 |
| 1.6G 内存 | 导出用流式 ZIP；评测本地跑；trace `meta_json` ≤4KB |
| 生产操作 | 改 `.env`、重启容器、切换配置必须先征得作者同意 |
| 双域名 | 四周内不用：Host-only Cookie 会让主站访客与登录态割裂 |
| 单文件行数 | 新模块按 ≤200 行、组件 ≤120 行拆分 |
| 颜色规范 | 只用 `light-*` / `dark-*` token 成对写，不加 hex |

---

## 11. 里程碑

- [ ] W1：member 额度与全局保险丝生效；游客第 3 篇上传被拒且 IP 兜底有效；新 Run 有生效配置快照；导出 ZIP 可打开
- [ ] W2：trace 五类可查；引用可点、刷新仍在；越权 404
- [ ] W3：`/lab` 可用；未登录可看 3 份剖面并验证来源
- [ ] W4：10 任务一条命令出结果；一次单变量 A/B 有结论；录屏与报告就绪

---

## 12. 假设与待确认

1. 上游 DeepSeek 流式是否支持 `stream_options.include_usage` 未验证；不支持则走字符估算并标注 `estimated`。
2. `system_prompt` 只存 id + version + hash，正文留在代码里；若后续需要整段回放，再单独迁移。
3. 评测集 10 个任务的具体题目由作者在 W4 开始时确定。
4. 游客上传的 `kind="temp"` 与 7 天过期沿用现有 `TEMP_DAYS` 逻辑，实现时需再次确认 `create_document` 的写入路径。
5. 生产环境当前注册开放；本计划**不关闭注册**，只用 member 日额度与全局保险丝控制成本。
