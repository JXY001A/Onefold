# Onefold Agent 实验平台：API 与前后端契约

> 状态：已停止实施，仅作历史草案。当前方案见[主线与轻量 Run 对比](onefold-mainline-run-comparison-plan.md)；不得按本文新增实验 API。

## 1. 通用约定

- 时间使用 ISO 8601 UTC；ID 为 UUID 字符串；金额携带环境配置的 `currency`、`pricing_version` 和 `estimated`；币种未配置时费用不可用。
- 列表返回 `{items, next_cursor}`，一期页面可不使用 cursor，但后端不得返回无上限数组。
- 失败使用 HTTP 状态 + 中文字符串 `detail`，稳定错误码放 `X-Onefold-Code`，兼容现有 `apiErrorText`。
- 创建和修改接口拒绝未知字段；Pydantic 校验错误保持 FastAPI 数组形状。
- 所有写接口回表校验 owner。前端 capability 只控制显示，不是授权依据。

新增能力：`experiment_create`、`experiment_run`、`experiment_view_own`、`experiment_view_all`、`experiment_score`。一期 member 可创建/查看，只有 superadmin 可运行；权限扩大只改 capability 映射。

## 2. 路由清单

| 方法与路径 | 用途 | 一期能力 |
|---|---|---|
| `GET /experiment-dimensions` | 获取可录入维度和禁用原因 | view own |
| `GET/POST /eval-suites` | 列表、创建草稿 Suite | create |
| `GET/PATCH/DELETE /eval-suites/{id}` | 详情、修改或删除草稿 | owner |
| `POST /eval-suites/{id}/scenarios` | 新增/批量新增场景 | owner |
| `PATCH/DELETE /eval-scenarios/{id}` | 修改/删除草稿场景 | owner |
| `POST /eval-suites/{id}/publish` | 校验并发布不可变版本 | owner |
| `POST /eval-scenarios/from-run/{run_id}` | 从自有 Run 生成场景草稿 | owner |
| `GET/POST /experiments` | 列表、创建 draft | view/create |
| `GET/PATCH/DELETE /experiments/{id}` | 详情、修改或删除 draft | owner |
| `POST /experiments/{id}/preflight` | 重新解析并返回预算/阻断项 | owner |
| `POST /experiments/{id}/start` | 冻结定义并创建 Trials | run |
| `POST /experiments/{id}/cancel` | 请求协作取消 | owner |
| `GET /experiments/{id}/trials` | 分页查看 Trial 状态 | view |
| `GET /experiment-trials/{id}` | 查看单个 Trial、指标和关联 Run | view |
| `GET/POST /experiments/{id}/review-pairs` | 获取匿名回答对、提交双侧人工评分 | score |
| `GET /experiments/{id}/report` | 获取结构化报告 | view |
| `GET /lab/runs*` | 保留现有 Run 列表/详情/Diff | lab view |

## 3. 创建 Suite 与 Scenario

`POST /eval-suites`

```json
{"name":"长上下文事实保持","description":"比较压缩策略是否保留关键约束"}
```

返回 `201`：`{"id":"...","version":1,"status":"draft"}`。

`POST /eval-suites/{id}/scenarios` 支持单条或 `items` 数组，数组最多 20 条：

```json
{"items":[{"name":"素食约束","query":"给我一份晚餐建议","history":[{"role":"user","content":"我只吃素食"}],"memory_fixture":[],"document_scope":{},"assertions":[{"type":"not_contains","value":"牛排"}],"tags":["约束保持"]}]}
```

发布返回 `200`：`{"id":"...","version":1,"status":"published","fingerprint":"sha256:...","scenario_count":5}`。校验失败不部分发布。

## 4. 维度注册表

`GET /experiment-dimensions` 返回：

```json
{"schema_version":1,"items":[{"key":"model.temperature","label":"模型随机度","layer":"model","value_type":"number","min":0,"max":2,"step":0.1,"options":null,"stochastic":true,"min_repetitions":3,"enabled":true,"disabled_reason":null,"depends_on":[],"help":"值越高，回答差异通常越大。"}]}
```

后端以同一 Registry 校验创建、preflight 和执行，不能只在返回接口中声明规则。

## 5. 创建与修改 Experiment

`POST /experiments`

```json
{
  "name":"低温度是否提高事实稳定性",
  "hypothesis":"temperature 从 0.7 降到 0.2 会提高断言通过率且成本不增加",
  "suite_id":"suite-id",
  "dimension_key":"model.temperature",
  "variants":[{"label":"A","value":0.7},{"label":"B","value":0.2}],
  "primary_metric":"assertion_pass_rate",
  "guardrails":[{"metric":"cost","operator":"lte_ratio","value":1.1}],
  "repetitions":3,
  "budget":{"max_tokens":120000,"max_cost":5,"max_duration_s":1800}
}
```

返回 `201` 的 draft 详情。`PATCH` 接受同结构的可修改字段，但 status 不是 draft 时返回 `409 experiment_frozen`。

## 6. Preflight

`POST /experiments/{id}/preflight` 不创建 Trial，不调用模型：

```json
{
  "ready":true,
  "trial_count":30,
  "estimated":{"tokens_min":30000,"tokens_max":90000,"cost_min":0.8,"cost_max":2.4,"currency":"CNY","pricing_version":"...","estimated":true},
  "changed_fields":["model.temperature"],
  "controls":{"model":"deepseek-flash","tools":"disabled","suite_fingerprint":"sha256:..."},
  "blockers":[],
  "warnings":[{"code":"estimated_price","message":"费用为估算值。"}],
  "preflight_hash":"sha256:..."
}
```

示例中的 CNY 不是代码默认值；实际值必须来自 `PRICING_CURRENCY`，与配置的百万 Token 单价一致。

启动请求必须带最后展示的 `preflight_hash`。服务端重新计算；不一致返回 `409 preflight_stale`，要求用户重新确认预算。

## 7. 启动、进度与取消

`POST /experiments/{id}/start` 请求 `{"preflight_hash":"sha256:..."}`，成功返回 `202`：

```json
{"id":"...","status":"queued","trial_count":30,"completed":0,"failed":0,"contaminated":0}
```

前端每 2 秒请求 `GET /experiments/{id}`；页面隐藏后退到 10 秒，终态停止。返回包含 `progress`、`budget_used`、`current_trial`、`warnings`，不返回全部 Trial。

```mermaid
sequenceDiagram
    participant F as 前端
    participant A as API
    participant W as Worker
    F->>A: POST preflight
    A-->>F: hash + 预算 + blockers
    F->>A: POST start(hash)
    A-->>F: 202 queued
    W->>A: claim/finish trials
    loop 非终态
      F->>A: GET experiment
      A-->>F: status + progress
    end
    F->>A: GET report
```

`POST /experiments/{id}/cancel` 幂等：draft 返回 409；终态返回当前状态；queued/running 写 `cancel_requested_at` 并返回 `202 cancelling`。Worker 不再领取新 Trial，并取消当前可取消任务。

## 8. Trial 与报告

`GET /experiments/{id}/trials?status=&scenario_id=&cursor=&limit=30` 返回摘要：Variant、Scenario、重复序号、状态、Run ID、主指标、成本、耗时、污染原因。点击后使用现有 `/lab/runs/{run_id}` 查看 Trace。

`GET /experiments/{id}/report` 在未完成时返回 `409 report_not_ready`；完成后返回：定义快照、Variant、样本量、主指标、保护指标、逐场景配对差、成本/延迟分布、失败与污染清单、结论状态和 Markdown 文本。

review-pairs 的 GET 返回由 experiment/scenario/repetition 确定的匿名 `pair_id`、回答一/二和 rubric，不返回 Variant/Trial ID。POST 请求 `{"pair_id":"...","answer_one":{"score":1..5,"note":""},"answer_two":{"score":1..5,"note":""}}`；后端按 seed 映射并写 Metric。同一评分者重复提交覆盖旧值并记录时间。

## 9. 稳定错误码

| 状态 | `X-Onefold-Code` | 含义 |
|---|---|---|
| 400 | `dimension_invalid` | 维度值、依赖或断言不合法 |
| 403 | `experiment_forbidden` | 无归属或能力不足；子资源越权统一使用此码 |
| 404 | `experiment_not_found` | 主资源不存在；管理员之外不泄露他人 ID 是否存在 |
| 409 | `experiment_frozen` | 非 draft 修改 |
| 409 | `preflight_stale` | 定义或依赖在确认后变化 |
| 409 | `report_not_ready` | 实验还没有可读报告 |
| 422 | FastAPI validation | 字段类型或长度错误 |
| 429 | `experiment_budget_exceeded` | 用户或全局实验预算不足 |

## 10. 服务边界

API 只调用 `services/experiments` 门面，不直接查询表。门面建议暴露 `create_suite`、`publish_suite`、`create_experiment`、`preflight`、`start_experiment`、`request_cancel`、`list_trials`、`get_report`；查询与状态机分别拆文件，避免单文件超过 200 行。

现有 `/api/lab/runs` 保持兼容；实验 API 只返回关联 ID，不复制 Run Detail。任何新增轮询都必须可取消，前端卸载页面时清理定时器。
