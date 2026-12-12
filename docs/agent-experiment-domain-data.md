# Onefold Agent 实验平台：领域与数据设计

> 状态：已停止实施，仅作历史草案。当前方案见[主线与轻量 Run 对比](onefold-mainline-run-comparison-plan.md)；不得按本文创建实验领域表。

## 1. 聚合关系

```mermaid
erDiagram
    EVAL_SUITE ||--o{ EVAL_SCENARIO : contains
    EXPERIMENT ||--|{ EXPERIMENT_VARIANT : defines
    EXPERIMENT ||--o{ EXPERIMENT_TRIAL : schedules
    EVAL_SCENARIO ||--o{ EXPERIMENT_TRIAL : executes
    EXPERIMENT_VARIANT ||--o{ EXPERIMENT_TRIAL : uses
    EXPERIMENT_TRIAL ||--o{ TRIAL_STEP : contains
    TRIAL_STEP }o--|| RUN : references
    EXPERIMENT_TRIAL ||--o{ METRIC_RESULT : receives
    EXPERIMENT ||--o{ EXPERIMENT_REPORT : produces
```

Experiment 是配置聚合根；EvalSuite 是场景聚合根。Run、Message、Trace、Citation 继续使用现有表，不复制模型输出。Trial 负责把实验定义与实际 Run 连接起来。

## 2. 表结构

### 2.1 `eval_suites`

| 字段 | 类型/规则 |
|---|---|
| `id` | UUID 字符串主键 |
| `owner_key` | `user:<id>`，一期游客不能创建 |
| `name` / `description` | 80 / 500 字以内 |
| `version` | 同一逻辑 Suite 从 1 递增 |
| `status` | `draft` / `published` / `archived` |
| `fingerprint` | 发布时对规范化场景计算 SHA-256 |
| `scenario_count` | 冗余计数，发布事务内更新 |
| `created_at` / `published_at` | timestamptz |

索引：`(owner_key, created_at)`、`(owner_key, name, version)`；published 后禁止更新内容，只能复制为下一版本。

### 2.2 `eval_scenarios`

| 字段 | 类型/规则 |
|---|---|
| `id` / `suite_id` | UUID；服务层确认 Suite 归属 |
| `position` / `name` | 稳定排序；同 Suite 名称唯一由应用校验 |
| `query` | Text，1～8000 字 |
| `history_json` | 规范化 user/assistant 消息数组 |
| `memory_fixture_json` | 实验专用文本卡片数组，不保存真实 memory item ID |
| `document_scope_json` | kb/document ID 列表及冻结策略 |
| `assertions_json` | 确定性断言数组 |
| `rubric` / `tags_json` | 人工评分说明与标签 |
| `fingerprint` | 单场景输入、Fixture、断言的 SHA-256 |

索引：`(suite_id, position)`。所有 JSON 写入前由 Pydantic schema 校验，读取旧版本失败时返回不可执行状态，不猜测修复。

### 2.3 `experiments`

| 字段 | 类型/规则 |
|---|---|
| `id` / `owner_key` | UUID；归属回表校验 |
| `name` / `hypothesis` | 80 / 500 字以内 |
| `status` | `draft`、`queued`、`running`、`evaluating`、`completed`、`cancelled`、`failed` |
| `suite_id` / `suite_fingerprint` | 启动时冻结，不跟随 Suite 后续版本 |
| `dimension_key` | 一期唯一变化维度 |
| `base_spec_json` / `base_spec_hash` | 启动前解析的公共控制配置 |
| `primary_metric` / `guardrails_json` | 主指标与保护阈值 |
| `repetitions` | 1～5 |
| `budget_json` / `preflight_json` | 用户上限与最后一次预检快照 |
| `cancel_requested_at` | 非空表示 Worker 应协作取消 |
| `created_at` / `started_at` / `ended_at` | timestamptz |
| `error` | 实验级失败摘要，最长 2000 字 |

索引：`(owner_key, created_at)`、`(status, created_at)`。只有 draft 可修改；启动事务将定义冻结并创建全部 Trial。

### 2.4 `experiment_variants`

字段：`id`、`experiment_id`、`label`（A/B）、`position`、`patch_json`、`resolved_spec_json`、`spec_hash`、`created_at`。一期每个 Experiment 恰好两行，服务层检查 patch 只包含 `dimension_key`。

### 2.5 `experiment_trials`

| 字段 | 类型/规则 |
|---|---|
| `id` | UUID 主键 |
| `experiment_id` / `variant_id` / `scenario_id` | 逻辑关联，无 FK |
| `repetition` / `order_index` | 重复序号与真实执行顺序 |
| `seed` | 平台生成；供应商不支持时仍用于盲评排序 |
| `status` | `pending`、`running`、`evaluating`、`completed`、`contaminated`、`cancelled`、`failed` |
| `requested_spec_hash` / `effective_spec_hash` | 请求与实际配置指纹 |
| `started_at` / `ended_at` | timestamptz |
| `contamination_json` / `error` | 降级、公平性破坏和失败原因 |

唯一索引：`(experiment_id, variant_id, scenario_id, repetition)`；任务领取索引：`(status, order_index)`。

### 2.6 其余表

- `trial_steps`：`id, trial_id, step_no, run_id, status, input_hash, output_hash`；一期一个 Trial 只有一个 Step，但保留一对多结构。
- `metric_results`：`id, experiment_id, trial_id, evaluator_id, evaluator_version, evaluator_owner_key, metric_name, numeric_value, passed, detail_json, created_at`；人工评分记录评分者，自动评测为空。
- `experiment_reports`：`id, experiment_id, report_version, metrics_fingerprint, content_json, markdown_text, created_at`；同 fingerprint 可幂等重建。
- `experiment_artifacts`：一期仅保存较大 Fixture/报告附件的 `kind, owner_key, content_hash, storage_path, size_bytes, visibility, expires_at`，禁止存绝对外部 URL 和密钥。

### 2.7 现有 `runs` 变更

新增 Alembic 列：`run_kind`（`chat`/`experiment`，默认 `chat`）、`effective_spec_json` 和 `pricing_currency`。实验 Run 使用 `conversation_id=NULL`、`turn_no=0`，通过 `trial_steps` 关联，不创建聊天会话；旧数据自动按 chat 读取。

## 3. JSON 契约

### 3.1 History Fixture

```json
[{"role":"user","content":"我只吃素食"},{"role":"assistant","content":"已经了解。"}]
```

只允许 user/assistant、非空 content；禁止 system、tool_calls、tool 和内部 `_note` 字段，避免借 Fixture 注入高权限消息。

### 3.2 Assertions

```json
[
  {"type":"contains","value":"素食"},
  {"type":"not_contains","value":"牛排"},
  {"type":"citation_count_gte","value":1},
  {"type":"tool_called","name":"web_search","expected":false}
]
```

一期类型固定为 contains、not_contains、citation_count_gte、tool_called。断言结果逐项保存，不能只留总分；正则与自定义脚本评测延后，避免不受控执行和回溯风险。

### 3.3 Spec 快照

Variant 保存用户意图 patch；Experiment 保存公共 base；Trial/Run 保存完整 requested 与 effective spec。哈希对排序后的 UTF-8 JSON 计算，浮点按 JSON 标准值保存，不使用展示文案参与哈希。

## 4. 状态机

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> queued: start
    queued --> running: first trial claimed
    running --> evaluating: trials terminal
    evaluating --> completed: report built
    queued --> cancelled: cancel
    running --> cancelled: cancel acknowledged
    queued --> failed: setup error
    running --> failed: experiment-level error
    evaluating --> failed: report error
```

单个 Trial 失败不把 Experiment 置为 failed；只有定义损坏、数据库不可用或报告无法生成等实验级错误才失败。部分 Trial 失败的实验仍可 completed，并在报告中显示完成率。

## 5. 一致性与事务

- 发布 Suite：锁定 Suite，校验场景，计算所有 fingerprint，更新计数与状态，单事务提交。
- 启动 Experiment：锁定 draft，重新 preflight，冻结 spec 与 suite，创建 Variants/Trials，改 queued，单事务提交。
- Claim Trial：`FOR UPDATE SKIP LOCKED` 取最小 order_index，写 running 与 lease 时间后提交，再执行外部调用。
- Trial 收尾：Run、Trace 先按现有容错落库；Trial 状态和 Metric 独立事务，重复执行按唯一键幂等。
- 删除一期只支持归档，不物理删除已执行实验；草稿可删除，服务层检查没有 Trial 后再删关联草稿行。

## 6. 数据隔离与保留

所有读取先按 `owner_key` 找 Experiment/Suite，再查询子对象，不能仅凭子对象 ID 返回数据。`LAB_VIEW_ALL` 只读；执行、评分和取消仍要求 owner 或专门管理能力。

Trace 不保存完整 Prompt、文档正文和记忆正文；Fixture 正文属于私有数据。公开报告必须生成脱敏副本。默认保留期：Run/Metric 随实验保留，临时 Artifact 30 天；调整保留策略需独立迁移和产品确认。
