# Onefold Agent 实验平台：执行、隔离与评测设计

> 状态：已停止实施，仅作历史草案。当前方案见[主线与轻量 Run 对比](onefold-mainline-run-comparison-plan.md)；不得按本文建设实验执行面。

## 1. 执行组件

```mermaid
flowchart LR
    J[Experiment Job] --> O[Trial Orchestrator]
    O --> S[Scenario Sandbox]
    S --> C[Spec Resolver]
    C --> R[run_once]
    R --> A[AgentRuntime]
    A --> E[Evidence Recorder]
    R --> V[Deterministic Evaluators]
    V --> M[Metric Store]
    M --> B[Report Builder]
```

职责边界：Orchestrator 只调度；Sandbox 只准备隔离输入；Resolver 只解析和校验配置；`run_once` 负责一次 Run 生命周期；AgentRuntime 不碰数据库；Evaluator 只读固化输出与证据；Report Builder 只聚合 Metric。

## 2. `run_once` 契约

```text
RunOnceRequest
  owner_key, user_id, run_kind
  query, requested_spec
  history_fixture, memory_fixture, document_scope
  side_effect_policy, experiment_context

RunOnceResult
  run_id, status, answer, citations, plan
  requested_spec, effective_spec
  usage, trace_steps, contamination, error
```

`run_kind=chat` 继续创建/使用 Conversation、真实历史、会话记忆快照，并在收尾投递记忆和压缩任务。`run_kind=experiment` 不创建 Conversation，不计算聊天配额，不投递记忆任务，不调度历史压缩，只使用 Scenario Fixture。

聊天 API 改为准备身份锁、配额和 SSE 后调用 `run_once`；实验 Worker 直接调用同一服务并消费结果。SSE 事件仍由 Chat 适配器转发，实验不新增 SSE 契约。

## 3. Spec 解析

```text
server_default
  + experiment.base_spec
  + variant.patch（只允许 dimension_key）
  + scenario capability constraints
  = requested_spec
  → runtime capability resolution
  = effective_spec
```

Resolver 必须纯函数化：输入显式配置和依赖健康快照，输出配置、warnings、blockers 与 hash。运行时若 embedding/rerank 等依赖失败，Agent 按聊天原则降级，但 Evidence 记录 requested/effective 差异，并由公平性规则决定 Trial 是否 contaminated。

一期将现有 `RunSpec` 拆为 `ModelSpec`、`LoopSpec`、`ContextSpec`、`RetrievalSpec`、`MemorySpec`、`ToolSpec`、`BudgetSpec`；主 `AgentSpec` 只组合子对象和 schema_version。各文件控制在 200 行内。

## 4. 组件注入改造

| 组件 | 当前问题 | 一期改造 |
|---|---|---|
| LLM | 支持 model/temperature，其他值来自 settings | 显式接收 ModelSpec；模型仍走白名单 |
| Loop | max_steps 可配置，计划工具未成为正式维度 | 根据 plan_mode 决定是否暴露 `todo_write` |
| History | 从真实 Conversation 读取并混合摘要 | experiment 直接消费 history Fixture 和 ContextSpec |
| Retrieval | strategy/rerank/candidates 读取全局 settings | `retrieve(query, scope, RetrievalSpec)`，返回 evidence |
| Memory | 从真实 owner 读取 | experiment 使用只读 Fixture Provider，禁止真实 Store |
| Tools | live 搜索有外部漂移 | 一期实验固定 disabled；Chat 行为不变 |

任何组件不得在执行过程中重新读取会影响实验的全局 settings。全局配置只能在创建 BaseSpec 时解析一次。

## 5. Scenario Sandbox

Sandbox 为每个 Trial 创建不可变输入：规范化 query、history、memory、document scope 和断言。它不复制生产表，而是把 Fixture 转成 ContextBuilder 可消费的对象。

- History Fixture 只含 user/assistant，系统备注由代码按统一模板生成。
- Memory Fixture 包装为 `[系统生成上下文｜不是用户输入]` 备注，遵守现有注入防护。
- Document scope 先校验 owner，再生成 corpus fingerprint；检索查询仍只看允许范围。
- compressed 模式用固定压缩模型、temperature=0 和 Prompt 版本生成 Artifact；同一 Scenario 只生成一次并供所有 Variant 复用，压缩成本单列。
- Sandbox 不允许工具访问、记忆写入、会话摘要写入和 Conversation 更新。
- 每次 Trial 结束销毁内存对象；数据库只留 hash、结构化证据和必要 Fixture 引用。

## 6. Trial 调度算法

1. 启动事务创建 A/B × Scenario × repetition 的 Trial。
2. 按 Scenario 和 repetition 成对；使用 experiment seed 决定每对执行 A→B 或 B→A。
3. Worker 以 `FOR UPDATE SKIP LOCKED` 领取最小 order_index，lease 后提交事务。
4. 创建 Sandbox、解析 Spec、调用 `run_once`、保存 Step 与 usage。
5. 运行确定性评测器，写 Metric，完成或污染 Trial。
6. 当前 Trial 结束后检查取消和预算；任一达到上限则取消剩余 pending。
7. 全部 Trial 终态后进入 evaluating；自动指标完成后，若 human_score 是主/保护指标则等待全部有效回答对评分，再生成报告。

Worker 并发固定 1。失败重试只针对启动前或明确可重试的网络错误，最多 2 次；模型已产生部分输出后不自动重试，避免把随机重跑伪装成同一次 Trial。

## 7. 取消与恢复

- Experiment `cancel_requested_at` 是持久化取消事实；Worker 每个 Trial 前后检查。
- 活跃 `run_once` 使用 task cancellation 停止上游流，Run 标记 cancelled；剩余 pending 批量标记 cancelled。
- Worker 心跳更新 lease；进程重启后，超过 10 分钟的 running Trial 被回收到 pending，已有 completed 不重复。
- 幂等键阻止重复 Trial；Run 创建成功但 Trial 未收尾时，恢复流程优先关联已有 trial_step，不再创建第二个 Run。

## 8. Evidence 与污染判定

Trace 一期沿用线性表，但 meta 增加 `requested`、`effective`、`input_fingerprint`、`output_summary` 和 `fallback_reason`；后续再迁移父子 Span，避免一期同时重写存储。

| 情况 | 聊天行为 | 实验判定 |
|---|---|---|
| dense embedding 失败并退化 sparse | 正常回答 | strategy 实验 contaminated；其他实验记录 warning |
| rerank 失败保持 RRF | 正常回答 | rerank 实验 contaminated |
| usage 只能估算 | 正常保存 | 可比较质量；成本指标标记 estimated |
| 某 Variant 超时 | 返回错误 | Trial failed，保留配对方但不计算该场景配对胜负 |
| corpus fingerprint 不一致 | 不应发生 | 阻断或 contaminated，不纳入结论 |

污染不等于失败：输出和成本仍可查看，但默认聚合排除，并报告排除数量与原因。用户可以切换查看含污染结果，不能覆盖原始判定。

## 9. 确定性评测器

统一接口：`evaluate(EvaluationInput) -> list[MetricValue]`；每个评测器有稳定 `id/version`。一期实现：

- `run_status_v1`：done=1，其余=0。
- `assertions_v1`：逐项执行 contains、not_contains、citation_count_gte、tool_called，输出每项和 pass rate。
- `usage_v1`：tokens_in、tokens_out、cost、duration_ms、model_calls、tool_calls。
- `citation_v1`：引用总数、有效数、唯一文档数；无引用要求时只记录不评分。
- `human_score_v1`：1～5 分与是否完成，结果按盲评映射归属 Variant。

所有文本断言限制输入长度；任何评测器异常只使本评测失败，不覆盖 Run 与其他 Metric。正则和自定义脚本不进入一期。

## 10. 可选 LLM Judge

Judge 输入只包含 Scenario、rubric 和匿名化回答，不包含 Variant 配置。A/B 顺序按 seed 随机；Judge 输出结构化分数、理由和置信度。保存 Judge 模型、temperature、Prompt hash、usage 与版本。

Judge 失败不阻断确定性报告；启用时其成本单独计入 evaluation_cost，不混入被测 Variant 成本。Judge 不得读取私人记忆原文以外的用户信息。

## 11. 聚合与报告

配对指标以同 Scenario、同 repetition 的 A/B 为单位。报告至少输出样本数、有效配对数、均值、中位数、P95、标准差或四分位范围、绝对差和相对差；样本少于 5 时不输出显著性措辞。

结论规则：主指标改善且全部保护指标通过为 `candidate_recommended`；主指标下降为 `baseline_preferred`；差异小或保护指标冲突为 `tradeoff`；有效配对不足为 `insufficient_evidence`。结论文案必须带样本量与限制。

报告 JSON 是事实，Markdown 从 JSON 确定性生成。重建报告不能再次调用模型，除非用户显式选择生成独立的“叙述摘要”。

## 12. 预算

每个模型调用前检查 Experiment 已用 Token/费用/时长；达到任一硬上限时不再发起调用。费用未知时 max_cost 不作为唯一预算，必须同时设置 max_tokens 或 max_duration。

被测成本、上下文压缩成本、Judge 成本分别累计；预检使用场景历史长度、输出预算、max_steps 和重复次数估算上下界。预算不是配额替代品，用户/全局实验日配额在启动时另行检查。

## 13. 运行验收

- Chat 行为、SSE、取消、记忆和历史压缩不回归；experiment 不产生 Conversation 和记忆任务。
- 相同 Scenario 的 A/B requested spec 只有一个字段不同，effective 差异可追溯。
- Worker 崩溃重启不会重复 completed Trial，预算和取消能阻止后续模型调用。
- 组件降级仍可得到回答，但污染结果不会进入默认胜负结论。
- 后端全量测试通过，并新增 Spec、Resolver、Sandbox、调度、污染、评测和报告测试。
