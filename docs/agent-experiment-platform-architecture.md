# Onefold Agent 实验平台系统架构设计

> 状态：已停止实施，仅作历史研究草案｜替代方案：[主线与轻量 Run 对比](onefold-mainline-run-comparison-plan.md)｜日期：2026-12-07
> 关联文档：[现有系统架构](architecture.md)｜[平台规划审计](ONEFOLD_PLAN_V3_AUDIT.md)
> 实施附册：[一期范围](agent-experiment-phase-one.md)｜[领域与数据](agent-experiment-domain-data.md)｜[API 契约](agent-experiment-api-contract.md)｜[界面设计](agent-experiment-ui-design.md)｜[执行与评测](agent-experiment-runtime-evaluation.md)｜[实施计划](agent-experiment-implementation-plan.md)
## 1. 定位与设计结论

Onefold 的目标不是聊天产品附带一个 RAG 对比页，而是**可复现、可对比、可解释的 Agent 技术实验平台**。日常聊天负责发现问题和沉淀场景；实验室冻结变量、批量执行并形成证据；胜出的方案再发布为日常 Agent 配置。

```mermaid
flowchart LR
    U[日常使用] --> S[保存为 Scenario] --> E[创建 Experiment] --> T[执行 Variants × Scenarios × Repetitions]
    T --> V[Trace 与 Metrics] --> R[实验报告] --> P[发布胜出配置] --> U
```

### 目标

- 比较模型参数、Prompt、Agent 循环、规划策略、工具、RAG、记忆、上下文压缩、Skill 与预算等技术点。
- 同时回答“效果是否更好”“为什么”“代价是多少”“在哪些任务上退化”。
- 支持单轮问题、多轮会话和带工具的工作流场景；保存完整配置与证据快照。
- 先适配当前单机、单应用副本和 1.6G 服务器，再逐步扩展，不引入重型分布式基础设施。

### 非目标

- 第一阶段不做线上流量分桶，不拿真实用户做自动 A/B。
- 第一阶段不做自动调参、自动提示词进化或多 Agent 编排平台。
- 不承诺完全确定性；平台负责冻结可控条件并呈现随机性和外部漂移。

## 2. 当前基线与差距

| 已有能力 | 可复用价值 | 目标差距 |
|---|---|---|
| `RunSpec` 与 `runs.spec_json` | 保存单轮生效配置 | 配置仍扁平，部分组件读取全局 settings，不能安全覆盖所有实验维度 |
| `AgentRuntime` | 已有 ReAct、计划、工具和流式事件 | HTTP 入口与运行准备耦合，缺少独立 `run_once` 和场景沙箱 |
| `TraceCollector` / `traces` | 已记录 context、retrieval、model、tool、citation、fallback | 还是线性步骤，缺少父子 Span、阶段输入指纹和 requested/effective 配置 |
| `task_hash`、Lab Run/Diff | 可查同任务 Run 并人工比较 | 没有 Experiment、Variant、Scenario、Trial、Metric、Report |
| 会话记忆快照、历史摘要、RAG、引用 | 可作为首批实验组件 | 有状态能力尚未隔离；外部工具和语料没有统一快照/回放协议 |

## 3. 核心领域模型

| 对象 | 定义 |
|---|---|
| Experiment | 一项实验：假设、主指标、保护指标、基础配置、变量、场景集、重复次数和预算 |
| Variant | 一个候选方案；保存白名单配置差异，同时固化完整 `ResolvedAgentSpec` |
| EvalSuite | 不可变版本的场景集合，用于复用和回归测试 |
| Scenario | 一项测试任务；可以包含多轮步骤、文档、初始记忆、工具回放和期望结果 |
| Trial | 一个 Variant 在一个 Scenario 上的一次完整执行，可包含多个 Run |
| Run | 一次 Agent 调用，继续复用现有 runs/messages/traces/citations |
| MetricResult | 某评测器对 Trial、Run 或阶段产生的结构化指标 |
| Report | 按实验配置和指标版本生成的可再生汇总，不作为唯一事实来源 |
| SpecRelease | 经人工确认后发布的不可变 AgentSpec 版本，可回滚并追溯来源实验 |

实验执行矩阵为 `Variants × Scenarios × Repetitions`。A/B 只是两个 Variant；同一模型参数扫描是 A/B/n；关闭某组件是消融实验；多个变量同时变化属于多因素实验，必须显式标记，不能伪装成单变量结论。

## 4. 目标系统架构

```mermaid
flowchart TB
    subgraph UI[体验层]
      Chat[Chat 日常工作区] --- Lab[Lab 实验工作区] --- Report[报告与回归]
    end
    subgraph Control[实验控制面]
      API[Experiment API] --> Validate[变量与兼容性校验] --> Matrix[矩阵展开与成本预检] --> Jobs[持久化实验任务]
    end
    subgraph Execution[执行面]
      Worker[Experiment Worker 并发 1] --> Sandbox[Scenario Sandbox] --> Factory[Runtime Factory] --> Runtime[Agent Runtime]
      Runtime --> Components[模型 / Prompt / Loop / Context / RAG / Memory / Tools / Skills]
    end
    subgraph Evidence[证据与评测面]
      Runtime --> Bus[Evidence Bus]
      Bus --> Runs[(Runs / Messages)]
      Bus --> Spans[(Trace Spans / Artifacts)]
      Runs --> Eval[Evaluator Registry]
      Spans --> Eval
      Eval --> Metrics[(Metric Results)]
      Metrics --> Builder[Report Builder]
    end
    UI --> API
    Jobs --> Worker
    Builder --> UI
```

| 分层 | 职责 | 建议代码位置 |
|---|---|---|
| HTTP | 鉴权、参数、状态码，不执行实验 | `api/experiments.py`、`api/eval_suites.py` |
| 实验服务 | 定义、校验、矩阵、预算、任务状态 | `services/experiments/` |
| 运行内核 | 解析配置、构造组件、执行一次 Agent 调用 | `agent/spec.py`、`agent/runtime_factory.py`、`services/runs/run_once.py` |
| 场景沙箱 | 准备历史、文档、记忆、工具回放并隔离写入 | `services/experiments/sandbox.py` |
| 评测服务 | 确定性规则、人工评分、可选模型裁判 | `services/evaluation/` |
| 后台执行 | `SKIP LOCKED` 抢任务、串行执行、恢复僵尸任务 | `workers/experiment.py` |

## 5. 可实验 Agent 配置

`AgentSpec` 使用版本化、嵌套、强类型结构，禁止前端提交任意 JSON 路径；数据库同时保存 Variant Patch、解析后的完整配置和实际生效配置。

```text
AgentSpec(schema_version)
├─ model: provider / model / temperature / top_p / max_tokens / seed
├─ prompt: template_id / version / hash / variables
├─ loop: direct|react|plan_execute / max_steps / stop_policy
├─ context: history / truncation / compression / token_budgets
├─ retrieval: enabled / strategy / top_k / candidates / fusion / rerank
├─ memory: disabled|read_only|sandbox_write / retrieval / write_policy
├─ tools: allowlist / live|record|replay / timeout / result_budget
├─ skills: ids / versions / content_hashes
└─ budget: max_tokens / max_cost / max_duration / max_tool_calls
```

配置解析链：`BaseSpec + VariantPatch + ScenarioOverride → ResolvedSpec → EffectiveSpec`。前两者表达实验意图，`EffectiveSpec` 记录降级后的真实行为；三者均计算哈希。后端维护 `DimensionRegistry`，为每个可实验字段声明类型、范围、兼容条件、是否随机、是否需要沙箱、最低重复次数和可用角色，UI 只根据注册表生成受控表单。

组件通过统一端口接入 Runtime，每个实现必须提供 `id/version`、配置校验、输入指纹、执行结果和 Evidence；组件不能自行读取全局 settings。首批端口为 Model、Prompt、Loop、ContextBuilder、Compressor、Retriever、MemoryProvider、ToolExecutor 和 SkillLoader。

## 6. 实验执行与公平性

```mermaid
sequenceDiagram
    participant U as 用户
    participant C as 控制面
    participant W as Worker
    participant S as Sandbox
    participant R as AgentRuntime
    participant E as Evaluators
    U->>C: 定义假设、Variants、Suite、指标与预算
    C->>C: 校验单变量/多因素、展开矩阵、预估成本
    U->>C: 确认启动
    C->>W: 持久化 Trials
    loop 按 Scenario 配对并交错 A/B 顺序
      W->>S: 从同一 Fixture 创建隔离环境
      S->>R: ResolvedSpec + ScenarioStep
      R-->>S: 输出 + Trace + Usage + WriteSet
      S-->>W: Run IDs 与未提交副作用
      W->>E: 规则评测 / 盲评 / 可选模型裁判
    end
    W->>C: 聚合 Metrics 并生成 Report
    C-->>U: 效果、成本、波动、退化案例与证据
```

- 同一 Scenario 的各 Variant 使用相同 Fixture，执行顺序随机或交错；随机参数至少重复 3 次，temperature 较高时建议 5 次以上。
- 模型 seed 仅在供应商支持时使用；报告展示均值、中位数、离散程度和逐案例配对差，不用一次最佳结果代表方案。
- 冻结 `model/provider`、Prompt hash、代码版本、语料指纹、记忆快照、历史快照、工具 cassette、评测器版本和价格版本。
- 记忆默认 `sandbox_write`：允许读取相同初始快照，只记录待写集合，不回写真实用户记忆；上下文压缩始终从同一原始历史生成。
- 工具支持 live、record、replay；公平对比优先 replay，miss 必须显式失败或标记污染，不能偷偷改走 live。
- 每个 Trial 使用幂等键 `(experiment_id, variant_id, scenario_id, repetition)`；单 Trial 失败不终止整场实验，支持取消、续跑和僵尸任务回收。

## 7. 证据、评测与结论

Trace 从线性事件升级为父子 Span：scenario、context、memory、retrieval、compression、planning、model、tool、finalize。Span 只保存结构化摘要、指纹、耗时、Token、成本、错误、降级和 artifact 引用，不直接保存密钥、完整 Prompt、网页正文或记忆正文。

| 层级 | 指标示例 |
|---|---|
| 通用 | 成功率、端到端延迟、Token、成本、步骤数、工具次数、错误和降级率 |
| 组件 | 检索 Recall/MRR、压缩率与事实保留、记忆命中/写入质量、工具成功率 |
| 任务 | Exact Match、事实覆盖、引用有效率、约束满足、任务完成度 |
| 主观 | 人工盲评；可选 LLM Judge，必须冻结模型、Prompt、顺序随机化和评测版本 |

实验必须指定一个主指标和若干保护指标。报告只有在主指标改善且保护指标未越界时才推荐候选方案；否则输出“无明确胜者”或“存在取舍”。默认展示逐场景差异、均值/分位数、波动、失败聚类和质量—成本 Pareto，不把不透明加权总分作为唯一结论。

## 8. 数据模型

```mermaid
erDiagram
    EXPERIMENT ||--o{ VARIANT : defines
    EVAL_SUITE ||--o{ SCENARIO : versions
    EXPERIMENT ||--o{ TRIAL : schedules
    VARIANT ||--o{ TRIAL : uses
    SCENARIO ||--o{ TRIAL : executes
    TRIAL ||--o{ TRIAL_STEP : contains
    TRIAL_STEP }o--|| RUN : references
    TRIAL ||--o{ METRIC_RESULT : receives
    RUN ||--o{ TRACE : emits
    EXPERIMENT ||--o{ REPORT : generates
    REPORT }o--o| SPEC_RELEASE : recommends
```

新增表建议为 `experiments`、`experiment_variants`、`eval_suites`、`eval_scenarios`、`experiment_trials`、`trial_steps`、`metric_results`、`experiment_reports`、`experiment_artifacts`、`agent_spec_versions`。沿用项目约定不建数据库外键，由服务层校验关联；所有用户数据保存 `owner_key`，核心查询建立组合索引。Suite、Scenario 和已发布 Spec 不可原地修改，只能生成新版本；Report 可删除重建，Run、Metric 和配置快照才是事实来源。

## 9. API、权限与界面

- API：一期提供实验 CRUD、Variant 校验、Suite/Scenario 版本、preflight、start/cancel、Trial 与 Report；pause/resume 属于目标态。
- 能力：`experiment_create`、`experiment_run`、`experiment_view_own`、`experiment_view_all`、`experiment_publish_spec`；首版仅 superadmin 可执行高成本实验。
- Lab 导航分为“实验、运行记录、报告”；创建向导按“假设 → 场景 → 变量 → 指标 → 预算确认”推进，结果页支持矩阵概览、逐场景下钻和 Trace 并排对比。
- 所有越权判断回表校验 owner；Artifact 设置保留期和可见性；公开报告只引用脱敏静态快照，绝不暴露原始记忆、文档正文和工具凭据。

## 10. 部署、可靠性与资源约束

- 普通聊天继续使用身份锁和全局信号量；实验使用独立预算与并发 1 的 Worker，不能挤占聊天配额，也不能扩大 app 副本数。
- 1.6G 生产服务器首版只负责查看报告和小实验；批量实验优先在本地运行同一 Worker，使用同一 PostgreSQL 契约。禁止在服务器构建镜像。
- 一期任务状态为 draft/queued/running/evaluating/completed/cancelled/failed；目标态再增加 paused/resume，所有失败均记录原因。
- 所有增强能力继续遵守失败降级，但实验报告必须记录降级；可能破坏公平性的降级将 Trial 标记为 contaminated，不纳入默认胜负结论。

## 11. 四期产品演进路线

总体采用“离线单变量证据 → 高级实验 → Agent 架构对比 → 线上优化”的顺序；一期按四周交付，具体 W1–W4 任务、测试和阶段门见[实施计划](agent-experiment-implementation-plan.md)，二至四期当前只定义方向，不提前冻结接口。

| 阶段 | 核心目标 | 能力提纲 | 进入条件与完成标志 |
|---|---|---|---|
| 一期：单变量 A/B 闭环 | 证明平台能公平、可复现地比较一项 Agent 技术变量 | 两个变体、场景集、10 类参数、串行执行、Trace、自动指标、人工盲评、报告 | 四周内完成三组示范实验；结果可复跑、可解释、无真实记忆副作用 |
| 二期：高级离线实验 | 从单变量验证扩展到复杂配置研究 | 多变体与多变量、参数网格、多轮连续会话、工具 Record/Replay、可版本化 Judge、自定义评测器、实验模板与基线管理 | 一期重复性和恢复机制稳定；复杂实验能控制变量、预算和污染并给出统计结论 |
| 三期：Agent 系统级对比 | 比较单 Agent 与多 Agent 以及不同协作拓扑 | Supervisor、Router、顺序/并行协作、角色与消息协议、子任务 Trace、贡献和失败归因 | 组件端口与 Trace 支持树状执行；能说明多 Agent 的质量收益是否覆盖延迟和成本 |
| 四期：线上优化与发布 | 把离线证据安全转化为真实使用效果 | 线上流量 A/B、灰度发布、配置回滚、持续回归、跨版本趋势、受约束自动调参和告警 | 离线评测与发布门禁可信；线上实验具备隐私、配额、止损、审计和一键回滚能力 |
