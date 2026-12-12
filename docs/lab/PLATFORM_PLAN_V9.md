# 归一 · Onefold 平台规划 v9（Workflow Diff 与可视化）

- 版本：v9 ｜ 日期：2026-11-29 ｜ 状态：规划稿，未实施。
- 关系：v8 保留为历史稿；v9 接续 P3-A 之后的 Workflow Diff、评测与公开证据。
- 当前基线：P0–P3-A 已完成；P3-B 静态 Demo/落地页已完成；P4 评测未开始。

## 0. 一句话方向

Onefold 的 Lab 不再用数字表比较 Run，而是把一次研究任务渲染成**可交互的 workflow**：

> 相同路径只画一次，分叉和失败才展开；数字退到节点详情里。

## 1. 技术选型

| 决策 | 内容 |
|---|---|
| 图引擎 | **React Flow（`@xyflow/react`）暂定** |
| 选型理由 | 原生 React 节点；自定义图标/卡片成本最低；交互、缩放、节点抽屉成熟 |
| 暂不选择 | FlowGram.AI（偏完整 AI 编排平台）、X6（复杂拓扑/编辑更重）、LiteGraph（Canvas、非 React 节点） |
| 使用边界 | 只做**只读 workflow 查看与 Diff**；本期不做节点拖拽编排、连线编辑、工作流执行器 |
| 备选 | 若 React Flow 在循环布局/大规模节点上不达标，再评估 FlowGram.AI 或 X6 |

选型闸门：先用一条真实 Run 做 6 节点 POC，亮暗各看一次；若节点图标、分叉和来源联动达到预期，再进入正式实现。

## 2. 目标视觉

### 2.1 共享主干 + 分叉

```text
                 同一个问题
                     │
              [准备上下文]
                     │
              [检索知识]
                     │
              [模型决策 ①]
               /          \
       A: 搜索 ✓          B: 直接回答
          │                    │
       [模型 ②]                │
          \                  /
           [答案 + 引用]
```

- 共同节点只画一次；差异节点分叉。
- 颜色：A 青、B 紫、变化琥珀、失败红、相同灰。
- 相同节点弱化，缺失节点虚线。
- 每条边按执行顺序连接；工具循环显示为回环。

### 2.2 节点图标

| kind | 图标 | 节点内容 |
|---|---|---|
| context | `layers` | 上下文构成条（system/history/memory/RAG） |
| retrieval | `search` | 来源卡片堆叠 |
| model | `psychology` | 模型名、耗时、是否带工具 |
| tool | `build` | 工具名、成功/失败/超时 |
| citation | `format_quote` | 有效/无效引用数 |
| fallback | `warning` | 降级旁路 |
| answer | `article` | 答案摘要（不含全文） |

数字只在 hover / 点击后的右侧抽屉出现；主画面不堆 token 报表。

### 2.3 来源层

- 底部来源卡片：共享来源、A 独有、B 独有。
- 点击来源，左右答案中的引用角标同时高亮。
- 共享/独有判断使用 `chunk_id`；没有 chunk_id 时退化为“同文档 + 同页码/章节”。

### 2.4 交互

- 节点 hover：另一侧对应节点同步高亮。
- 节点点击：打开右侧详情（耗时、token、meta）。
- “只看差异”：隐藏相同节点。
- 播放/步进：两条路径从共同起点依次点亮。
- 尊重 `prefers-reduced-motion`。

## 3. 数据与 API

### 3.1 trace 补充

新增字段（建议 revision 3）：

| 字段 | 作用 |
|---|---|
| `traces.phase` | context / retrieval / loop / tool / citation / answer |
| `traces.parent_step` | 工具属于哪次模型决策；用于分叉与回环 |
| `traces.iteration` | 第几轮 ReAct 循环 |

旧 trace 保持 null，前端按顺序降级为时间线。

### 3.2 Workflow API

```text
GET /api/lab/runs/{id}/workflow
GET /api/lab/runs/diff?left=&right=&view=workflow
```

返回：

```json
{
  "nodes": [
    {"id":"n1","run":"left","phase":"retrieval","kind":"retrieval",
     "label":"检索知识","status":"same","step":2,"meta":{}}
  ],
  "edges": [
    {"source":"n1","target":"n2","kind":"sequence"},
    {"source":"n2","target":"n3","kind":"branch","run":"left"}
  ],
  "answer": {"excerpt":"...","citations":[]}
}
```

- `nodes/edges` 由后端生成，前端不解析 trace 猜边。
- 旧 Run 缺失 phase/parent 时返回时间线模式。
- Diff 的 `outcome` 增加答案摘要和引用统计，不再只有长度。

## 4. 文件规划

| 文件 | 内容 |
|---|---|
| `backend/migrations/versions/<rev3>_trace_workflow.py` | phase / parent_step / iteration |
| `backend/app/services/lab_workflow.py` | trace → nodes/edges、共享主干、分支对齐 |
| `backend/app/api/lab.py` | `/workflow` 路由与 `view=workflow` |
| `backend/tests/test_lab_workflow.py` | 时间线、分叉、缺失字段降级 |
| `frontend/src/components/lab/workflow/WorkflowCanvas.tsx` | React Flow 画布 |
| `frontend/src/components/lab/workflow/WorkflowNode.tsx` | 自定义节点与图标 |
| `frontend/src/components/lab/workflow/WorkflowEdge.tsx` | 顺序/分叉/回环边 |
| `frontend/src/components/lab/workflow/SourceRail.tsx` | 共享/独有来源卡片 |
| `frontend/src/components/lab/workflow/WorkflowDiff.tsx` | 双 Run 编排与联动 |
| `frontend/src/lib/workflow.ts` | 节点/边类型、布局、颜色 token |
| `frontend/src/pages/Lab.tsx` | 详情/Diff 切换 Workflow 视图 |
| `frontend/src/components/landing/RunDiffSection.tsx` | 复用静态 workflow 快照 |

依赖：`@xyflow/react`；布局优先固定 phase 坐标，必要时再接 `elkjs`。不引入通用图表库。

## 5. 阶段

### V9-M1 · POC

- 一条真实 Run，6 个节点：context → retrieval → model → tool → model → citation。
- 自定义图标、亮暗主题、节点 hover。
- 对比静态快照的视觉效果，确认后再继续。

### V9-M2 · Workflow 数据

- 迁移 `phase/parent_step/iteration`。
- runtime 写入 phase/parent。
- `lab_workflow` 生成 nodes/edges；旧数据降级。

### V9-M3 · Workflow Diff 页面

- 共享主干 + 分叉 + 来源卡片。
- 只看差异、节点抽屉、播放/步进。
- 替换 Lab 当前表格主视图，表格保留为“工程详情”。

### V9-M4 · 评测与结论

- P4 的 10 个任务、runner、单变量 A/B。
- Diff 顶部增加“更好/更差/持平 + 证据”，不把数字冒充结论。
- 公开 Demo 使用同一份脱敏 workflow 快照。

### V9-M5 · 公开与录屏

- 落地页三幕：同一问题 → 两条路径 → 来源与答案。
- 60 秒录屏。
- 不暴露用户标识、个人记忆、system prompt 全文。

## 6. 验收

- POC：6 节点在亮暗主题下可读，图标与分叉一眼可辨。
- 正式：同任务两条 Run 能生成共享主干 + 分叉；点击来源联动答案角标。
- 旧 Run 没有 phase/parent 时不报错，降级为时间线。
- Member 只能看自己的 Run；guest 不能进 Lab。
- `pytest` 全绿；`tsc --noEmit`；`npm run build`。
- 所有新增文件 ≤200 行，React 组件 ≤120 行。

## 7. 明确不做

节点拖拽编排、连线编辑、工作流执行器、节点市场、BPMN、自动布局服务、图表库、PDF 原文定位、多 Agent 编排。

## 8. 待确认

1. React Flow POC 是否通过观感闸门。
2. 正式版是否接 `elkjs` 自动布局，还是固定 phase 坐标。
3. 来源独有/共享是否以 `chunk_id` 为准。
4. 公开 Demo 是否使用同一问题与文档片段。
