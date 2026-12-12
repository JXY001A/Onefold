# Onefold Agent 实验平台：实施计划与 Agent 任务书

> 状态：已停止实施，不再允许分派。当前实施依据见[主线与轻量 Run 对比](onefold-mainline-run-comparison-plan.md)；以下任务仅作历史参考。

## 1. 开工前置条件

- 先收尾当前工作区未提交的 Plan、状态栏、todo 相关改动，迁移和测试全绿后形成独立提交。
- 确认本地 PostgreSQL 16 + pgvector 可用并迁移到 head；记录基线后端测试、前端类型检查和构建结果。
- 不在生产服务器开发、构建镜像或执行迁移；生产操作另行获得用户确认。
- 每个阶段单独提交，禁止把无关重构、视觉改版和实验功能混在一个提交。

## 2. 依赖顺序

```mermaid
flowchart LR
    P0[0 稳定基线] --> P1[1 Spec 与组件注入]
    P1 --> P2[2 run_once 与沙箱]
    P2 --> P3[3 数据与 API]
    P3 --> P4[4 Worker 与评测]
    P4 --> P5[5 前端与报告]
    P5 --> P6[6 联调与作品集]
```

### 分派规则

- 一个 Agent 一次只领取一个编号任务；依赖阶段门未通过时不得提前修改下游文件。
- 开工先报告将修改的文件和现有脏改动重叠点；发现重叠先停，不覆盖其他人的工作。
- 交付必须包含改动摘要、实际执行的验证命令、结果、未解决问题和下一任务所需输入。
- 任务只实现本文明确范围；需要新增表、接口或依赖时先回到设计文档确认，不能自行扩大一期。

## 3. 阶段 0：稳定当前基线（1～2 天）

### 任务 0.1 当前改动收口

- 核对 `agent/plan.py`、`status_bar.py`、`tool_step.py`、Run plan 列和前端 PlanStrip 的契约。
- 运行迁移、后端全测、前端类型检查和构建；修复当前改动自身问题，不顺手开发实验功能。
- 更新 `docs/architecture.md` 中已过期的 RAG、citation、Trace 描述。

完成目标：工作区基线可独立运行和回滚，后续 Agent 不需要在脏改动上猜测。

## 4. 阶段 1：AgentSpec 与组件注入（3～4 天）

### 任务 1.1 强类型 Spec

- 新建平级 Spec 模块：model、loop、context、retrieval、memory、tool、budget；`agent/spec.py` 负责组合与兼容旧 v1 JSON。
- 实现规范化序列化、schema_version、hash、requested/effective 快照。
- 建立 `DimensionRegistry`，实现一期十个维度、依赖/冲突和 capability 过滤。
- 成本配置增加 `PRICING_CURRENCY`，未同时配置币种和输入/输出价格时只记录 Token，不显示金额。

测试：默认配置快照、旧 Run 读取、非法范围、单字段 patch、稳定 hash、禁用维度原因。

### 任务 1.2 组件显式配置

- LLM 接收 ModelSpec；Loop 根据 plan_mode 过滤 todo 工具。
- `rag/retrieve.py` 接收 RetrievalSpec，拆 sparse/dense/hybrid 路径，保留失败降级。
- ContextBuilder 接收 history_mode/max_turns；Memory Provider 支持 disabled/read_only Fixture。
- Trace 记录 requested/effective 与 fallback，不保存正文。

测试：每个维度确实改变执行路径；不传新 Spec 时 Chat 行为与基线一致。

阶段门：用直接服务调用完成 temperature、history_mode、retrieval.strategy、memory.mode 四类 A/B，并在 Run 快照与 Trace 中证明生效。

## 5. 阶段 2：统一运行入口与沙箱（2～3 天）

### 任务 2.1 `run_once`

- 从 `api/chat.py` 抽取 Run 生命周期到 `services/runs/run_once.py`，定义 Request/Result。
- Chat 适配器继续负责身份锁、配额、SSE 和 Conversation；现有事件名与取消行为不变。
- Finalizer 增加 side_effect_policy，experiment 禁止记忆任务、历史压缩和聊天配额副作用。

### 任务 2.2 Scenario Sandbox

- 实现 History/Memory/Document Fixture 校验、owner 检查、corpus fingerprint 和只读上下文构造。
- experiment Run 使用 `run_kind=experiment`、无 Conversation，通过返回值提供 Trace/usage。

测试：Chat 回归、实验不写 Conversation/MemoryJob/Summary、Fixture 注入防护、文档越权、取消后的部分 Run。

阶段门：同一 query 能分别经 Chat 与 Sandbox 执行；实验路径只产生允许的数据行。

## 6. 阶段 3：领域模型与 API（3～4 天）

### 任务 3.1 表与迁移

- 新增 `models/experiment.py`，按单文件限制必要时拆 `evaluation.py`；统一从 models 门面导出。
- 新建 Alembic revision，创建九张实验表并给 runs 增列；不加外键。
- 实现 repository/query、状态枚举和 JSON Pydantic schema。

验证：`alembic upgrade head`、`alembic current`、旧 Run 可读、重复 upgrade 安全。

### 任务 3.2 Suite API

- API 仅解析和鉴权；业务放 `services/experiments/suites.py` 与 `scenarios.py`。
- 实现草稿 CRUD、批量场景、从 Run 导入、发布版本与 fingerprint。

### 任务 3.3 Experiment API

- 实现 Dimension、draft CRUD、preflight、start、cancel、状态、Trial 列表和 Report 读取。
- 新增 capability 并同步 `/me`；错误码写响应头，detail 保持中文字符串。

测试：owner 越权、角色能力、draft 冻结、stale preflight、并发 start 幂等、上限和分页。

阶段门：不用前端即可通过 API 创建 5 场景 Suite、完成预检并生成 30 个 pending Trial。

## 7. 阶段 4：Worker、评测与报告（3～4 天）

### 任务 4.1 实验任务队列

- 在 `services/experiments/jobs.py` 实现 claim/finish/fail/requeue，使用 `SKIP LOCKED` 和 lease。
- `workers/experiment.py` 只接入通用 runner，进程内并发固定 1。
- 同步 `.env.example`、`server.env.example` 和 compose；Worker 健康检查显式关闭，生产启用前先做内存验收。
- 实现配对交错顺序、预算检查、取消、崩溃恢复和 Trial-Step-Run 幂等关联。

### 任务 4.2 评测器

- 实现 run status、assertions、usage、citation、human score；每个有 id/version。
- 文本断言限制输入长度；评测失败与 Trial 运行失败分离，一期不执行正则或自定义脚本。
- LLM Judge 放独立开关，默认关闭，成本单列。

### 任务 4.3 报告构建

- 聚合有效配对、失败、污染、均值/中位数/P95/离散程度、主指标和保护指标。
- 生成稳定 JSON 与确定性 Markdown；结论使用四态规则，不强行选赢家。

测试：领取并发、重复恢复、预算中止、协作取消、降级污染、评测异常、少样本结论、报告幂等。

阶段门：Worker 可跑完整 30 Trial；杀进程后恢复，无重复完成项；报告数字能从 Metric 重新计算。

## 8. 阶段 5：前端（4～5 天）

### 任务 5.1 请求与 Hooks

- 新建 `lib/experiments.ts`、`lib/evalSuites.ts` 和类型；统一走 `apiRequest`。
- 实现 Suite、Wizard、列表、详情和进度 hooks；轮询支持可见性降频、终态停止和卸载清理。

### 任务 5.2 Suite 与向导

- 实现 Lab 页内导航、Suite 列表/编辑/发布、批量粘贴和从 Run 导入。
- 实现五步向导、服务端 draft 恢复、DimensionRegistry 表单、preflight 和防重复启动。

### 任务 5.3 进度、报告与 Trial

- 实现实验状态与预算进度、取消、结果四页签、场景矩阵、盲评和 Trial 下钻。
- 将现有 Run 页面迁至 `/lab/runs`，保留 RunDetail/Diff，不复制请求逻辑。

验证：类型检查、构建、亮暗主题、320px/桌面、键盘 Tab、toast、真实 API 全流程截图。

阶段门：非开发者可在 UI 内完成“建 Suite → 建实验 → 预检 → 运行 → 看报告 → 下钻证据”。

## 9. 阶段 6：联调与发布材料（2～3 天）

- 准备至少三个 Suite：temperature 事实稳定性、上下文压缩事实保持、检索策略引用质量。
- 每组保存假设、控制变量、实际结果、失败案例和成本；不得挑选单次最好结果。
- 全量测试、迁移回放、资源观测；本地验证 Worker 峰值内存后再提出生产启用方案。
- 更新 README、架构文档、部署文档和 60～90 秒演示脚本；文档改动本身不会触发部署。

最终阶段门：面试官能在 5 分钟内理解“提出假设—控制变量—执行—证据—结论—取舍”的完整链路。

## 10. 推荐提交顺序

1. `refactor(agent): 引入版本化 AgentSpec 与维度注册表`
2. `refactor(runs): 抽取统一运行入口与实验副作用策略`
3. `feat(experiment): 新增场景集和实验领域模型`
4. `feat(experiment): 新增预检与实验 API`
5. `feat(experiment): 新增串行 Worker 与恢复机制`
6. `feat(evaluation): 新增确定性评测和实验报告`
7. `feat(lab): 新增实验录入、进度和报告界面`
8. `docs(lab): 补充实验案例与部署说明`

每个提交必须可独立通过其影响范围的测试；迁移和模型代码同提交，前端不得先依赖未合并 API。

## 11. 测试矩阵

| 层级 | 必须覆盖 |
|---|---|
| 单元 | Spec/Registry、hash、状态机、断言、聚合、污染规则、预算 |
| 数据库 | 迁移、owner 隔离、并发 start、SKIP LOCKED、僵尸回收、幂等 |
| 服务 | Chat/experiment 副作用差异、Sandbox、取消、失败降级、报告重建 |
| API | capability、错误码、分页、冻结、preflight stale、越权 |
| 前端 | Wizard 恢复、字段依赖、轮询清理、终态、盲评、空/错/加载态 |
| E2E | 两 Variant × 两 Scenario × 两次重复的最小真实模型闭环 |

## 12. 总体验收与停止线

验收必须同时满足：后端全测、`test_rag.py`、迁移 head、前端类型检查与构建、亮暗截图、真实引用验证、实验无真实记忆副作用、取消/恢复验证、所有新增文件行数合规。

若四周进度不足，按顺序保留：统一 Spec → run_once → 两 Variant 单变量 → Suite/Trial → 确定性指标 → 报告 → UI。优先删除 LLM Judge、人工盲评、复杂图表和从 Run 导入，不能删除 owner 隔离、预算、幂等、污染标记和配置快照。
