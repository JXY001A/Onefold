# P3 契约：Lab 与 Run Diff（P3-A）

- 版本：P3-A ｜ 日期：2026-11-29 ｜ 状态：P3-A 与静态 Demo/落地页已完成；录屏待做。
- 前置：P2 已完成（trace/usage/citation，迁移 head `e9f0a1b2c3d4`）。
- 范围：只读 Lab API + `/lab` 页面 + Run Diff。静态公开 Demo、落地页剖面、录屏属于 P3-B，等真实 A/B 数据后再导出。

## 1. 访问与可见性

| 身份 | 能力 | Lab |
|---|---|---|
| guest | 无 | 403 |
| member | `LAB_VIEW_OWN` | 只看自己的 Run；工具参数原文隐藏 |
| admin | `LAB_VIEW_OWN` | 只看自己的 Run；完整详情 |
| superadmin | `LAB_VIEW_OWN` + `LAB_VIEW_ALL` | 可看全部 Run |

越权一律 404，不暴露 Run 是否存在。

## 2. API

```text
GET /api/lab/runs?task_hash=&limit=20
GET /api/lab/runs/{run_id}
GET /api/lab/runs/{run_id}/trace
GET /api/lab/runs/diff?left={id}&right={id}
```

### Run 列表项

```json
{
  "id": "...",
  "task_hash": "...",
  "question": "用户问题（截断 200 字）",
  "spec_preset": "demo",
  "model": "deepseek-flash",
  "status": "done",
  "started_at": "...",
  "ended_at": "...",
  "tokens_in": 100,
  "tokens_out": 50,
  "cost": null,
  "pricing_version": "unconfigured",
  "usage_estimated": false,
  "citations": 2,
  "trace_steps": 5
}
```

- `task_hash` 缺省不过滤；传入时只返回同任务历史。
- `limit` 1–50。
- 旧 Run 缺 spec/trace 时字段为 null/0，不报错。

### Run 详情

```json
{
  "run": {"...列表项..."},
  "spec": {"...spec_json..."},
  "trace": [
    {"step":1,"kind":"context","name":"prepare_context","elapsed_ms":0,
     "tokens_in":0,"tokens_out":0,"cost":null,"error":null,"meta":{}}
  ],
  "citations": [{"id":"c1","filename":"...","page":2,"valid":true}],
  "answer": "最终回答（截断 500 字）"
}
```

- member：`tool` 步骤的 `meta.args` 移除；admin/superadmin 保留。
- trace 只返回 owner/public 可见性；secret 永不返回。
- 不返回 system prompt 全文、网页正文、记忆正文。

### Run Diff

统一为 `sections[]`：

```json
{
  "comparable": true,
  "task_hash": "...",
  "controls": {"history":"off|on|unknown","memory":"off|on|unknown","corpus":"unknown"},
  "confounders": [],
  "left": {"...列表项...", "spec": {}},
  "right": {"...列表项...", "spec": {}},
  "sections": [
    {"section":"spec","items":[{"key":"max_steps","left":10,"right":3,"delta":-7,"status":"changed","detail":null}]}
  ]
}
```

- `comparable` 只由 `task_hash` 是否相同决定；不同则 400，提示“任务不同，不能做单变量对比”。
- `section` 顺序：`meta/spec/context/retrieval/tools/citations/outcome/cost`。
- item 统一 `{key,left,right,delta,status,detail}`；缺失用 null + `missing`。
- `tools` 按工具名+顺序对齐；`citations` 显示条数/有效无效/来源数，不显示覆盖率。
- `outcome` 只给状态、答案长度、是否完成；不把两段完整回答塞进 Diff。

## 3. Diff 计算

固定从已落库证据读取：

| 区块 | 来源 |
|---|---|
| spec | `runs.spec_json` 展开固定字段 |
| context | trace kind=context 的 meta |
| retrieval | trace kind=retrieval 的 meta |
| tools | trace kind=tool 的 name/meta |
| citations | 最终 assistant 的 `citations_json` |
| outcome | run.status + 最终回答长度 |
| cost | runs.tokens/cost/耗时 |

缺失字段显示未记录，不猜测。

## 4. 前端

- `/lab`：Run 列表 + 选中的 Run 详情；选择两条后打开 Diff。
- 导航项 `Lab` 只在 `me.capabilities` 含 `lab_view_own` 时显示；guest 不显示。
- `RunList`：问题、Spec、状态、时间、token、成本、引用数。
- `RunDetail`：摘要 + 时间线（natural language）；工具参数原文只给 admin 可见。
- `DiffView`：左右两栏 + 顶部结论；按 section 渲染表格；`changed/missing` 有明确状态。
- 不新增图表库；不实现筛选/分页之外的复杂交互。

## 5. 文件级改动

| 文件 | 改动 |
|---|---|
| `backend/app/services/lab_runs.py` | 新：访问控制、Run 序列化、trace/citation 读取、Diff 计算 |
| `backend/app/api/lab.py` | 新：四个只读端点 |
| `backend/app/main.py` | 挂载 `/api/lab` |
| `backend/app/agent/trace.py` | TraceStep 增加 `as_dict` 或由 lab_runs 统一转换 |
| `backend/tests/test_lab_runs.py` | 列表、越权、同任务 diff、缺失字段 |
| `frontend/src/lib/lab.ts` | 类型与请求封装 |
| `frontend/src/pages/Lab.tsx` | 页面编排 |
| `frontend/src/components/lab/RunList.tsx` | Run 列表 |
| `frontend/src/components/lab/RunDetail.tsx` | Run 详情/时间线 |
| `frontend/src/components/lab/DiffView.tsx` | Diff sections |
| `frontend/src/lib/nav.ts` / `SideNav` | 按 capability 显示 Lab |
| `frontend/src/lib/auth.ts` | `Me.capabilities` |
| `frontend/src/App.tsx` | `/lab` 路由 |

## 6. 验收

- guest 访问 `/api/lab/runs` 返回 403；member 只能看到自己的 Run，越权详情 404。
- 同 `task_hash` 的两个 Run 能生成 sections；不同任务返回 400。
- 详情能读到 spec、trace、引用；刷新不丢。
- member 详情不含工具参数原文；admin 含。
- `pytest` 全绿；`tsc --noEmit`；`npm run build`。
- 前端 `/lab` 亮暗截图；空态、加载态、错误态可见。

## 7. 明确不做

静态公开 Demo、落地页 RunDiffSection、录屏、评测任务、覆盖率、PDF 原文定位、分页器、图表库、Run 删除/重跑。
