# 归一 · Onefold 平台规划 v8（Run Diff 核心）

- 版本：v8 ｜ 日期：2026-11-29 ｜ 状态：P3-A 与静态 Demo/落地页已完成；录屏待做。
- 关系：v7 保留为历史评审稿；v8 是执行版。`docs/ROADMAP.md` 的 12 周内容降为长期愿景，不再作为近期顺序依据。

## 0. 一句话方向
Onefold 不是“带 Trace 面板的聊天产品”，而是**以 Run 为中心的 Agent 实验台**：同一个研究任务，能看见它怎么组织上下文、为什么查、信了哪段资料、换一份配置差在哪里。

平台是实验台；研究助手是第一个工作负载；公开面是静态证据页，不承担获客增长。

### 0.1 产品分层
| 层 | 作用 | 产品表达 |
|---|---|---|
| 信任层 | 结论有出处 | 引用角标、有效率、无效引用标记 |
| 解释层 | 过程可解释 | Trace：上下文、检索、工具、模型、降级 |
| 实验层 | 配置可比较 | Spec 快照、评测、**Run Diff** |

三层合起来才是“可复现的研究”；单拎任何一层都只是功能。
### 0.2 明确不做
开放注册增长、家人独立权益、多租户计费、数据导出、物理删除状态机、实时 `/live` Trace、Skill 网页导入、工具市场、MCP 生态、多 Agent、通用可观测性、独立 `specs` 表。
### 0.3 验收（缺一不可）
1. 任取一条新 Run，能读出实际生效的模型、工具、预算、prompt 版本、history/memory 开关。
2. 任取一条文档问答，能看到检索、工具、耗时、Token、可点击引用，刷新后仍在。
3. 同一 `task_hash` 的两份 Spec 各跑一次，Run Diff 能说清上下文、检索、工具、引用、成本、结果的差异。
4. 未登录访客 30 秒内看懂一次 Run 的证据链，并验证一条来源。
5. 10 个任务一条命令出结果；一次单变量 A/B 有结论、有失败样例、有代价说明。
6. 安全边界生效：member 日限、全站日限、游客上传日限 + IP 兜底、capability 后端强制。
7. `pytest` 全绿；`tsc --noEmit` 零错误；`npm run build` 通过；Alembic 在 head；既有 SSE 事件不破坏。
8. 工具失败、RAG/rerank 降级时，Trace 与 Diff 仍可读，并明确标 `degraded`。
## 1. 产品模型
### 1.1 Run 是一等公民
一次 Run = 一个问题 + 一份生效配置 + 一条执行轨迹 + 一组引用 + 一个结果 + 一份成本。

```text
Conversation 1 ── n Run ── 1 SpecSnapshot
                         ├─ n TraceStep
                         ├─ n Citation
                         └─ n Message / ToolCall
```

会话只是 Run 的容器。Lab 不是聊天记录的高级视图，而是实验记录列表；Run Diff 是 Lab 的主页面。
## 2. 目标架构
```text
浏览器  /（静态 Run Diff）  /lab（列表/详情/Diff）  /chat /documents /memory /login /admin
   │ HTTPS · SSE · HttpOnly Cookie
   ▼
Caddy（TLS · 反代 · SSE 不缓冲 · header_up X-Real-IP {remote_host}）
   ▼
FastAPI
  api/lab.py          /runs?task_hash= /runs/{id} /runs/{id}/trace /runs/diff
  api/chat.py         锁内配额 + spec 快照 + trace 落库
  api/documents.py    游客日限 / IP 兜底 / source_ip
  app/capabilities.py Capability + require_capability
  agent/spec.py       RunSpec 预设、角色映射、排除原因
  agent/trace.py      上下文/检索/模型/工具/引用/降级采集
  agent/runtime.py    只消费 spec，产出 trace 缓冲
  services/           trace_store · citations · pricing · quota · run_store
   ▼
PostgreSQL 16 + pgvector
  runs(+owner_key/task_hash/spec_preset/spec_json/pricing_version)
  traces · messages(+citations_json) · documents(+source_ip)
   ▼
worker ×2（记忆 / 文档索引） ｜ 外部：DeepSeek / OpenRouter / SMTP
```
## 3. Run Diff 设计
### 3.1 可比前提
- `task_hash = sha256(NFKC(去首尾空格 + 折叠连续空白(question)) + "\n" + task_set_version)`；不含历史、不含时间。聊天默认 `chat-v1`，评测任务用任务集版本。
- Diff 的两次 Run 必须同一 `task_hash`；不同则 `comparable=false`，UI 提示“任务不同，仅供参照”。
- A/B 必须控制所有上下文来源：新建会话（`history_scope="fresh"`）、`history.enabled=false`、memory 关闭或固定同一快照、检索语料固定；否则写入 `confounders`，结论降级为“参考”。
- 只比较真实记录到的字段；缺失显示“未记录”，不补猜。数值给 left / right / delta；成本估算时标 `estimated`。
### 3.2 对比维度
| 区块 | 比较内容 |
|---|---|
| meta | 任务、Spec 预设、模型、状态、时间、是否可比、confounders |
| spec | 模型、temperature、prompt id/version/hash、工具、检索、history、memory、预算、max_steps、排除项 |
| context | system/tools/skill/history/memory/RAG 各段 token、总预算、被裁内容 |
| retrieval | 候选数、入选 chunk、rerank 前后顺序、top_k、降级原因、语料版本 |
| tools | 调用了什么、参数摘要、成功/失败、耗时、fallback |
| citations | 引用条数、有效/无效编号数、来源文档数；覆盖率在 P4 才展示 |
| outcome | 回答摘要、评测通过项、失败样例；无评测时标“未评测” |
| cost | tokens_in/out、成本、总耗时、模型步数 |

### 3.3 API 形状
`diff` 统一为 `sections[]`，每节 `{section, items[]}`；item 至少含 `key/left/right/delta/status/detail`。`section` 取 `spec/context/retrieval/tools/citations/outcome/cost`。
```json
{
  "comparable": true, "task_hash": "...",
  "controls": {"history": "fresh", "memory": "off", "corpus": "fixed"},
  "left": {"run_id": "...", "spec": {}, "summary": {}},
  "right": {"run_id": "...", "spec": {}, "summary": {}},
  "diff": {"sections": [
    {"section": "spec", "items": [{"key": "max_steps", "left": 10, "right": 3, "delta": -7, "status": "changed"}]}
  ]}
}
```
### 3.4 页面
`/lab` 三块就够：Run 列表、Run 详情、Run Diff。
- 列表：任务、Spec、状态、时间、token/成本、引用条数；不显示覆盖率。
- 详情：摘要层 + 时间线层；工程详情折叠为键值表。
- Diff：左右两栏 + 顶部“这次改了什么”；先表格，后图表；覆盖率显示“P4 未评测”。
- 内部 kind 映射自然语言：context→准备上下文、retrieval→检索知识、tool→使用工具、model→分析并生成回答、citation→核对来源、fallback→能力降级。

### 3.5 公开 Demo
- 选一个真实研究任务，跑两份 Spec，导出两份 Run 和一份 Diff。
- 脱敏：去个人记忆、system prompt 全文、用户标识、敏感 URL；只留 hash、长度、来源元信息。
- 存 `frontend/public/demo/runs/`；落地页 `RunDiffSection` 读静态 JSON，不调用真实模型。
## 4. Trace 设计
Trace 字段由评测问题反推，不按“能采集什么”堆字段。
| kind | 必须记录 |
|---|---|
| context | 各段 token、预算、被裁原因、history/memory 是否注入 |
| retrieval | 候选数、入选数、rerank、top_k、耗时、降级 |
| model | 步数、是否带 tools、tokens、成本、耗时 |
| tool | 名称、参数摘要、成功/失败、耗时、fallback |
| citation | 有效/无效编号、引用条数 |
| fallback | 哪项能力降级、原因、替代路径 |

- 写入失败只记日志，不影响聊天；运行中不轮询，继续用现有 `tool_call` / `tool_result` SSE。
- 每 Run ≤50 行，`meta_json` ≤4KB；保留 90 天；system prompt 只存 hash/长度。
- 可见性：`public` / `owner` / `admin` / `secret`；member 看自己的摘要+时间线，看不到工具参数原文；admin 看自己的完整详情；superadmin 看全部；guest 只看静态 Demo。
- 90 天清理本期手动：`python -m app.tools.cleanup_traces --days 90`，不新增定时 worker。
## 5. 引用与 Spec
### 5.1 引用
- RAG 块编号 `[c1..cN]`，标签含文件名、页码、章节。
- 解析支持 `[c1]`、`[c1][c2]`、`[c1,c2]`、全角括号；无效编号只标记，不改写正文。
- `done` 之前发一次 `citation` 事件；`kind` 枚举为 `document|web|memory`，payload 固定为 `{items:[{id,kind,document_id?,url?,filename?,page?,heading_path?,snippet?,valid}]}`。
- **引用快照不依赖文档表存活**：`messages.citations_json` 自包含 `id/kind/document_id/chunk_id/filename/page/heading_path/snippet/valid`，不 join `documents`/`chunks`；`remove_document` 硬删后仍能渲染来源和“原文已删除”。
- P3 只统计引用条数、有效/无效数、来源文档数；覆盖率需要人工标注，P4 才展示。
### 5.2 Spec
- `RunSpec` v1：model、temperature、system_prompt_id/version/hash、tools、retrieval、`history:{enabled,turns}`、`memory:{enabled}`、budgets、max_steps、tool_mode。
- 预设写在 `agent/spec.py`：`default` / `demo` / `experiment`；不建 `specs` 表，等 Spec 编辑真正开始时再加。
- 快照字段用 `spec_preset`（预设名），不叫 `spec_id`；不指向不存在的 UUID。
- 工具被权限剔除时，快照写最终生效项，并在 `excluded` 写原因；旧 Run 的 `spec_json IS NULL` 显示“早期运行未记录”。
- `skills` 暂不进 v1 Spec；Skill 运行时接线单独排期。

| 预设 | 使用者 | 语义 |
|---|---|---|
| default | member / admin / superadmin | 完整工具、RAG、记忆；max_steps 10 |
| demo | guest | RAG 开、记忆关、工具限 web_search；max_steps 3 |
| experiment | 评测 / A-B（专用 eval owner） | fresh、memory off、固定语料；服务端解析，客户端不可选 |

## 6. 数据模型与迁移
| 迁移 | 变更 |
|---|---|
| revision 1 | `runs.owner_key/task_hash/spec_preset/spec_json/pricing_version`；`users.created_ip`；`documents.source_ip`；从 conversations 回填 owner_key |
| revision 1 索引 | `ix_runs_owner_task_started(owner_key, task_hash, started_at)`；`ix_runs_started_at(started_at)`；`ix_users_created_ip(created_ip, created_at)`；`ix_documents_owner_created(owner_key, created_at)`；`ix_documents_source_created(source_ip, created_at)` |
| revision 2 | 新表 `traces`；`messages.citations_json` |

`runs` 与 `conversations` 不能直接建跨表复合索引，因此把 `owner_key` 冗余到 `runs`；同任务历史、全局日限、Trace 越权都少一次 join。不建评测表：结果写 `data/evals/<timestamp>.json`，记录 git sha、spec 预设、task set 版本、pricing 版本、人工覆盖率。

## 7. 执行阶段（时间盒是报警器，不是承诺）
时间盒：P0 0.5d ｜ P1 3d ｜ P2 6d ｜ P3 4d ｜ P4 4d ｜ 缓冲 3.5d。P2 是最高风险；5d 内 Trace 未跑通就把引用前端角标移入 P3。

### P0 · 契约冻结
- 定 `RunSpec` v1、`task_hash` 公式、`citation` payload、`/lab/runs/diff` 响应、trace 可见性。
- 产出 5 条评测问题草案：该查时查、不该查时克制、结论有来源、能用个人背景、降级仍可答；P4 扩成 10 个任务。
- 已定注册：保持开放；注册 IP 日限 3 个 + 新账号首日 15 轮；member 300 轮/日；全站 300 轮/日（全站先触发，member 上限作为个人天花板）。
- 已定可见性：member 看自己的摘要+时间线（无工具参数原文）；admin 看自己的完整详情；superadmin 全部。
- 退出：五份契约有文字定义，测试基线更新，争议项清零。

### P1 · 安全与快照
- 配额：member 日限、全站日限、游客上传 2 篇/日 + 总量 10 + 8MB + IP 6 篇/日；判定放进身份锁。
- Caddy 注入 `X-Real-IP`；`client_ip()` 受 `trust_proxy_headers` 开关控制：开则优先读头，空/非法则回退 `request.client.host`；关则忽略该头。补“有头/无头/伪造头且开关关闭”测试。历史 visits/email IP 不回溯。
- capability 后端强制；`/me` 返回 capabilities。
- `RunSpec` + `runs.owner_key/task_hash/spec_preset/spec_json` + 工具过滤 + 上下文预算。
- 退出：第 31 轮 403、游客第 3 篇 403、清 Cookie 仍受 IP 限；新 Run 能读出快照；旧 Run 降级可读。

### P2 · Trace 与引用
- 先定评测问题，再定 trace 字段。
- usage/成本：捕获 `include_usage`，多步求和；无 usage 时估算并标 `estimated`。
- traces 落库、引用编号/解析/SSE/持久化/历史还原；引用快照自包含。
- 前端引用角标与来源面板。
- 退出：一条文档问答能回答五个问题；刷新后引用仍在；Trace 写入失败不影响聊天。

### P3 · Run Diff 与公开证据
- `/lab` 列表、详情、Diff；`/runs?task_hash=` 查同任务历史；Diff 只展示可计算指标。
- 两份真实 Run 导出、脱敏、静态 Demo、落地页 RunDiffSection。
- 亮暗截图、键盘 Tab、60 秒录屏。
- 退出：同任务两份 Run 能指出至少三处真实差异；访客能验证一条来源；截图齐全。

### P4 · 评测与材料
- 10 个任务：确定性断言为主，联网题单列；dedicated eval owner，fresh 会话、关闭记忆、不触发压缩。
- 人工标注引用覆盖率；一次单变量 A/B；保留失败样例；报告写清“哪份更好、代价是什么、为什么采用”。
- 提供 `cleanup_traces` 手动命令；README 顶部补入口；全量回归。
- 退出：10 任务可复跑；A/B 有结论；`pytest`、`tsc`、`build` 全绿。

裁剪顺序：① P4 之前的覆盖率展示 → ② Lab 工程详情层 → ③ 第三份 Demo → ④ 联网评测题 → ⑤ 公开 Demo 附加说明。不可砍：安全边界、Run 快照、Trace 落库、引用快照、Run Diff 主链路、10 任务评测。超出时间盒当天上报；连续 2 天未回到盒内，按顺序裁。

## 8. 风险哨兵
| 风险 | 处理 |
|---|---|
| Diff 拿不同任务比较 | 强制 `task_hash`，不可比时警告 |
| A/B 被 history/memory/语料污染 | fresh 会话 + 关闭记忆或固定快照 + 固定语料；记录 confounders |
| Trace 字段回答不了研究问题 | 先定评测问题，再定字段 |
| 引用失真/原文已删 | 只允许真实检索块；引用快照自包含；无效编号标出 |
| 公开 Demo 泄露隐私 | 静态脱敏 + `visibility` + 人工复核 |
| 1.6G 内存与存储 | trace 行数/大小上限、90 天保留、手动清理 |

## 9. 待确认
DeepSeek 是否支持 `include_usage`；价格表版本与成本口径；第一个研究工作负载与公开 Demo 来源。
