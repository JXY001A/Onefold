# Onefold Agent 实验平台：前端界面与交互设计

> 一期在现有 `/lab` 基础上演进，不重写 Chat、Documents、Memory 页面。视觉继续遵守 Material-3 鼠尾草绿 token、暗色默认和现有 PageWorkspace 布局。

## 1. 信息架构

```mermaid
flowchart TB
    L[/lab 实验列表/] --> N[/lab/new 创建向导/]
    L --> D[/lab/experiments/:id 实验详情/]
    L --> S[/lab/suites 场景集/]
    L --> R[/lab/runs 运行记录/]
    D --> T[/lab/trials/:id Trial 详情/]
    T --> X[复用 RunDetail / DiffView]
```

侧栏仍只有一个“Lab”入口。Lab 顶部使用页内导航“实验 / 场景集 / 运行记录”，不把三个入口塞进全局侧栏。现有 `Lab.tsx` 的 Run 列表迁到 `/lab/runs`，接口保持不变。

## 2. 页面与路由

| 路由 | 页面组件 | 主要职责 |
|---|---|---|
| `/lab` | `LabExperiments.tsx` | 实验列表、状态筛选、空态、新建入口 |
| `/lab/new` | `LabExperimentNew.tsx` | 五步创建向导，只编排 Wizard 组件 |
| `/lab/experiments/:id` | `LabExperimentDetail.tsx` | 定义、进度、结果、Trial 列表和取消 |
| `/lab/suites` | `LabSuites.tsx` | Suite 列表、创建、发布和版本入口 |
| `/lab/suites/:id` | `LabSuiteDetail.tsx` | 场景编辑、批量粘贴、从 Run 导入 |
| `/lab/runs` | `LabRuns.tsx` | 迁移现有 Run List/Detail/Diff |
| `/lab/trials/:id` | `LabTrialDetail.tsx` | 单 Trial 指标、污染原因和关联 Run |

页面只做编排，单个 React 组件不超过 120 行。请求集中在 `lib/experiments.ts`、`lib/evalSuites.ts`；数据动作放 `hooks/`。

## 3. 实验列表页

页头：标题“实验室”、说明“用相同场景比较不同 Agent 配置”、主按钮“创建实验”。下方显示页内导航和状态筛选：全部、草稿、运行中、已完成、失败。

每行展示名称、唯一变化维度、A/B 值、场景数 × 重复次数、状态、完成进度、创建时间。费用只在有真实或估算 usage 时显示；估算值加“约”。行点击进入详情，草稿额外显示“继续编辑”。

空态分两种：没有实验时解释三步流程并提供“创建第一个实验”；筛选无结果时只提示“当前筛选下没有实验”。错误使用 toast，不在表格内显示原始 HTTP 文本。

## 4. 创建向导

```text
┌ 基本信息 ─ 场景 ─ 变量 ─ 指标预算 ─ 确认 ┐
│ 当前步骤标题与一句解释                         │
│ 表单字段；字段级错误紧贴输入框                 │
│                                               │
│ [保存草稿并退出]              [上一步] [下一步] │
└───────────────────────────────────────────────┘
```

向导状态由 `useExperimentWizard` 管理并在每次“下一步”保存 draft；刷新后从服务端恢复。不要把完整 draft 放 localStorage，避免保存 Fixture 敏感内容。

### 4.1 基本信息

- 名称输入、实验假设多行输入、主指标选择、最多三个保护指标。
- 假设下方给结构示例，不自动生成内容。
- 没有名称或假设不能进入下一步；保护阈值按指标显示相应单位。

### 4.2 场景

- 选择已发布 Suite；卡片显示版本、场景数、标签和更新时间。
- 提供“新建场景集”跳转，返回后保留当前 draft 并自动选中新发布版本。
- 右侧预览前 5 个 Scenario 的问题与断言数量，不展示完整记忆 Fixture。

### 4.3 实验变量

- 分层显示“模型 / Agent 循环 / 上下文 / 检索 / 记忆”。
- 选择一个 Dimension 后显示 A 与 B 两列控件；数字用输入框，不用仅滑块，枚举用 Select，布尔用 Switch。
- disabled 维度仍可见，旁边说明“当前不可用”的具体原因。
- 下方固定展示控制变量摘要：模型、Prompt 版本、工具状态、语料指纹和总预算。

### 4.4 指标与预算

- 输入重复次数、最大 Token、最大费用、最长时间；预算至少一项非空。
- 随机维度重复不足时显示警告与“改为推荐值”，不得自动修改。
- 费用字段展示币种；价格未配置时只能显示 Token 上限，并提示费用不可预估。

### 4.5 确认

- 调用 preflight，按“实验矩阵 / 唯一变量 / 控制变量 / 预算 / 风险”展示。
- blockers 使用错误列表并禁用启动；warnings 使用警告列表和确认勾选。
- 主按钮文案显示“启动 30 次运行”，点击时带 `preflight_hash`；提交中禁用重复点击。

## 5. 场景集页面

Suite 列表区分草稿、已发布和已归档。草稿可编辑、删除、发布；已发布只能查看或“复制为新版本”。

场景编辑表单分为“问题、上下文 Fixture、评测断言、标签”四段。History 用逐条角色编辑器；Memory Fixture 用文本行列表；文档使用现有文档选择数据，不重新实现上传。

批量粘贴弹窗只有 textarea、解析预览和确认；逐行去空白、报告重复与超限，不在前端静默丢弃。从 Run 导入通过 Run 选择器调用后端，敏感 Fixture 选择项默认关闭。

## 6. 实验详情页

页头显示名称、状态、唯一变量和操作。draft 显示“继续编辑/删除”；queued/running 显示“取消实验”；completed 显示“导出报告/复制实验”。

运行中布局：总进度、完成/失败/污染计数、预算消耗、当前 Scenario。每 2 秒更新；页面失焦后 10 秒；取消后显示“正在停止当前运行”，不假装立刻完成。

evaluating 且等待人工评分时优先显示“继续盲评”和剩余回答对数量；完成后使用四个页签：

1. 结论：主指标、保护指标、结论状态和限制。
2. 对比：每项指标 A/B 数值、差值、波动和样本数。
3. 场景：逐场景胜负、失败、污染，可进入 Trial。
4. 配置证据：BaseSpec、A/B Patch、环境 fingerprint 和评测器版本。

质量—成本关系使用简单散点或表格；一期数据少时优先表格，不为了视觉效果制造无意义图表。没有明确胜者时必须显示“无明确胜者”，不能强行给 B 打成功标签。

## 7. 人工盲评

待评分 Trial 显示“回答一 / 回答二”，顺序由后端 seed 决定，不显示 A/B。评分者分别给 1～5 分并可写备注；提交后锁定本轮展示，全部完成后报告揭示映射。

回答正文复用 Markdown 渲染链并继续 sanitize。人工评分说明单独展示，不能拼进被测回答。评分错误用 toast，输入分数缺失使用字段错误。

## 8. Trial 详情

顶部展示 Scenario、Variant、重复序号、状态、耗时、Token 和成本；污染时优先展示原因。中部展示断言逐项结果和输出；底部复用现有 `RunDetail` 查看 Trace、引用和计划。

同一 Scenario 的 A/B Trial 提供“并排比较”，调用实验对比接口或复用增强后的 Diff；不允许用户任意选择不同 Scenario 伪装为可比结果。

## 9. 前端文件拆分

```text
pages/LabExperiments.tsx          pages/LabExperimentNew.tsx
pages/LabExperimentDetail.tsx    pages/LabSuites.tsx
pages/LabSuiteDetail.tsx         pages/LabRuns.tsx
components/lab/ExperimentList.tsx   ExperimentWizard.tsx
components/lab/WizardBasics.tsx     WizardSuite.tsx
components/lab/WizardDimension.tsx  WizardBudget.tsx
components/lab/WizardReview.tsx     ExperimentProgress.tsx
components/lab/ExperimentReport.tsx TrialTable.tsx
components/lab/ScenarioEditor.tsx   AssertionEditor.tsx
hooks/useExperiments.ts          hooks/useExperimentProgress.ts
hooks/useExperimentWizard.ts     hooks/useEvalSuites.ts
lib/experiments.ts               lib/evalSuites.ts
```

若任一文件接近限制，按“展示、表单段、请求状态”拆平级文件，不在页面里堆请求和复杂状态。

## 10. 状态与数据流

- 服务端数据以请求结果为准；向导未保存字段仅留在 hook，本地不维护第二份长期缓存。
- `useExperimentProgress` 负责可见性切换、轮询、终态停止和卸载清理。
- 创建、发布、启动、取消成功后主动刷新相关列表；不做乐观更新实验状态。
- capability 缺失时隐藏写操作；直接访问仍由后端返回 403，前端 toast 显示中文原因。

## 11. 响应式与可访问性

桌面宽屏 A/B 配置两列，窄屏按 A 后 B 纵向排列；表格无法容纳时使用受控横向滚动。所有字段有 label，错误与帮助文案可被读屏关联；步骤切换后焦点移到步骤标题。

按钮禁用时显示原因；运行进度使用文本和 progress 语义，不只靠颜色。亮暗主题均使用 token；图标统一走 `Icon.tsx`；新增错误全部使用 toast。

## 12. 前端验收

- 五步向导刷新可恢复，后退不丢字段，重复点击不会创建两次实验。
- 320px、桌面宽屏、亮色、暗色均无重叠；键盘可完成创建与评分。
- 轮询在终态和卸载后停止；网络错误可重试且不会清空已保存 draft。
- `npx tsc --noEmit` 与 `npm run build` 通过，主要流程完成真实 API 联调截图。
