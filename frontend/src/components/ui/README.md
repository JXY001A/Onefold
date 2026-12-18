# ui/ 唯一出口对照表

> 规则：页面与业务组件**禁止散写原生控件样式**。需要什么先查本表；本表没有的，
> 在 `components/ui/` 新增组件后补登，再在页面引用。
> 审计：`python3 scripts/check_ui_primitives.py`（违规即报错，每阶段验收必跑）。

## 行为类（Radix 无头原语）→ 项目封装

| 需求 | 使用 | 文件 |
|---|---|---|
| 弹窗（表单/详情等非确认类） | `Dialog`（Radix）——参考记忆中心用法 | `@radix-ui/react-dialog` |
| 确认类弹窗（删除/清空，需强制选择） | `AlertDialog`（Radix）*待 P3a 接入* | — |
| 下拉菜单（更多操作等） | `DropdownMenu`（Radix） | `@radix-ui/react-dropdown-menu` |
| 选择器（筛选/表单选项） | `SelectField` | `components/ui/select.tsx` |
| 开关 | `Switch` | `components/ui/switch.tsx` |
| 页签（下划线/分段胶囊） | `Tabs` | `components/ui/kit.tsx` |
| 悬停提示（通用图标/文字） | `Tooltip`（Radix） | `components/ui/tooltip.tsx` |
| 右侧面板全屏 | `usePanelFullscreen` / `FullscreenButton` | `components/ui/fullscreen.tsx` |
| 悬停提示（「随后开放」类） | `Soon`（内部将换 Radix Tooltip） | `components/ui/Soon.tsx` |
| 双态按钮（专注/主题切换等） | *Radix Toggle 封装（待 P3b）* | — |
| 轻提示 | `useToast()`（内部将换 Radix Toast） | `context/ToastContext.tsx` |

## 样式类（无行为原语，统一基础件）

| 需求 | 使用 | 文件 |
|---|---|---|
| 按钮（主/次/幽灵/危险/文字 × md/sm/xs） | `Button` | `components/ui/button.tsx` |
| 单行输入 | `TextInput` | `components/ui/form.tsx` |
| 多行输入 | `Textarea`（`bare` 变体规划中） | `components/ui/form.tsx` |
| 筛选胶囊 | `Chip` | `components/ui/chip.tsx` |
| 徽章 | `Badge` | `components/ui/kit.tsx` |
| 卡片 | `Card` | `components/ui/kit.tsx` |
| 表格 | `TableShell/THead/Th/Td`（语义 table，保留原生） | `components/ui/table.tsx` |
| 文件上传（选择 + 拖拽 + 键盘） | *`FileDrop`（待 P2b）* | — |
| 可选列表行（文档/Skill 行） | *`SelectableRow`（待 P2b）* | — |

## 明确允许原生（例外清单）

| 场景 | 说明 |
|---|---|
| `FileDrop` 内部的 `<input type="file">` | 浏览器唯一文件选择方式，封装后不可见 |
| `<table>` 语义结构 | Radix 无表格原语；用 `ui/table.tsx` 封装 |
| `<a>` / `<Link>` 导航 | 语义即链接，不使用 Button 伪装 |
| landing 页 | 无交互控件（仅 canvas 与链接） |
| memory 详情中只读展示 span | 非控件，纯展示 |

## 新增控件流程

1. 查本表是否有现成组件；有 → 直接用。
2. 没有 → 在 `components/ui/` 新增（Radix 行为 + Tailwind 样式），补登本表。
3. 跑 `python3 scripts/check_ui_primitives.py` 确认无违规。
