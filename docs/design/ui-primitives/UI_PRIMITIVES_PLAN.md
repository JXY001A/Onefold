# 前端交互原语替换总计划（Radix + 统一基础件）

> 状态：规划（不施工）。2026-11-29。
> 目标：交互控件零散写——行为类走 Radix 无头原语，无行为原语的走 `components/ui/` 唯一出口；并用自动化审计防止再次遗漏。

## 1. Radix 原语清单（npm 实查版本）

**可用（30）**：accordion, alert-dialog, aspect-ratio, avatar, checkbox, collapsible, context-menu, dialog, dropdown-menu, form, hover-card, label, menubar, navigation-menu, popover, progress, radio-group, scroll-area, select, separator, slider, switch, tabs, toast, toggle, toggle-group, toolbar, tooltip, visually-hidden, slot；实验态：one-time-password-field, password-toggle-field。

**Radix 不提供**（必须走项目基础件或保持原生）：Input / Textarea / Button / Table / List / Badge / Card / 文件选择。
——业界一致做法（shadcn 的 Input/Button 也是原生标签+统一类），执行"统一出口"而非"全换 Radix"。

## 2. 已完成（本会话）

| 控件 | 现状 |
|---|---|
| Dialog | 记忆中心 编辑/确认弹窗（确认弹窗待改 AlertDialog，见 P3a） |
| DropdownMenu | 记忆中心「更多操作」 |
| Select | 记忆中心三个筛选 + 只读分类 |
| Switch | 记忆中心全局/单条开关 |
| Tabs | `kit.Tabs` 重写（登录 / 知识库 / 后台自动生效），滑动指示器 180ms |
| 基础件 | ui/Button（5 变体×3 尺寸，ref 透传）、ui/Chip、ui/Switch、ui/SelectField、ui/form TextInput/Textarea；auth 三表单与后台按钮已接入 |
| 动画 token | tailwind `animate-overlay-in / modal-in / menu-in` |

## 3. 待替换清单（逐项映射）

### chat（P3a + P3b + P4）
| 元素 | 位置 | 现状 | 目标 | 阶段 |
|---|---|---|---|---|
| 工具抽屉 | ToolDrawer.tsx:65-79 | 手写 fixed 弹层（无 role/aria） | **Radix Dialog**（右侧 drawer 样式保留） | P3a |
| 检查器 Tab（展开态 header + 收起态 4 列） | SourceInspector.tsx:38-57 | 手写按钮组，无 tab 语义 | **Radix Tabs**（新增 grid variant）+ 图标按钮 → ui/Button | P3b |
| 关闭/展开检查器图标按钮 | SourceInspector.tsx:43,57 | 手写 button | ui/Button ghost xs | P3b |
| 专注阅读 / 退出专注 / 上下文面板 | WorkspaceHeader.tsx:73-88 | 手写双态按钮 | **Radix Toggle**（pressed 语义）包 ui 样式 | P3b |
| 示例问题 | MessageList.tsx:49 | 手写 button | ui/Button secondary + 文本左对齐 variant | P4 |
| 检索详情/工具胶囊/检查器内文字按钮 | RetrievalStatus:41 / ToolStatus:23 / InspectorDocs:47 / InspectorMemory:23 | 手写 button | ui/Button ghost/text；ToolStatus 先核实是否被引用 | P4 |
| composer 输入 | ChatInput.tsx:40 | 裸 textarea | ui/Textarea 新增 `bare` 变体（聚焦态由外层卡片表达） | P4 |
| 停止/发送/附件/引用知识库按钮 | ChatInput.tsx | 手写 button | ui/Button（icon/ghost 变体） | P4 |
| Soon 包裹项 | ChatInput / SideNav / Skills | 自研 tooltip | **Radix Tooltip**（ui/Soon 保持 API） | P3b |

### documents（P2b）
| 元素 | 位置 | 现状 | 目标 | 阶段 |
|---|---|---|---|---|
| 上传按钮 | DocUpload.tsx:7-33 | label+hidden input | **ui/FileDrop**（不可见原生 input + 键盘可达 dropzone）+ ui/Button 外观 | P2b |
| 拖拽区 | DocUpload.tsx:36-71 | 无 role 的 div | FileDrop 组件（role=button、Enter/Space、drag 态） | P2b |
| 文档行选择 | DocList.tsx:36-49 | 手写 role=button 行 | **ui/SelectableRow**（统一键盘/aria-pressed 语义） | P2b |
| 删除/重试/发布/编辑 | DocList.tsx:80-94 | 手写 Action button | ui/Button text | P2b |

### skills（P2b)
| 元素 | 位置 | 现状 | 目标 | 阶段 |
|---|---|---|---|---|
| 行选择 | SkillList.tsx:23 | 手写 role=button | ui/SelectableRow | P2b |
| 启停开关 | SkillList.tsx:45 | 手写 role=switch | ui/Switch | P2b |

### admin（已完成部分）
| 元素 | 位置 | 现状 | 目标 | 阶段 |
|---|---|---|---|---|
| 操作按钮 | UserTable.tsx | 手写 button / ActionLink | ui/Button text ✅ 已迁 | P2a 完成 |
| 页签 | Admin 页 | kit.Tabs | Radix Tabs ✅ 自动生效 | 完成 |

### layout（P3b）
| 元素 | 位置 | 现状 | 目标 | 阶段 |
|---|---|---|---|---|
| 展开/收起导航、主题切换 | NavRail:28/32/76, SideNav:51/64, NavUser:42/53, ConversationGroups:51 | 手写 button；主题切换为双态 | ui/Button ghost icon；主题切换 → **Radix Toggle** | P3b |
| TopBar / ToolStatus / ConversationList / DocTable / PillTabs | 各自文件 | 疑似死代码（TopBar 旧 slate 样式） | 核实引用：在用→迁移；未用→保留文件标注（不删） | P3b |

### 共享组件（P3a/P3b）
| 元素 | 现状 | 目标 | 阶段 |
|---|---|---|---|
| MemoryConfirmModal | Radix Dialog | **Radix AlertDialog**（确认类语义/强制选择） | P3a |
| ToastContext + ToastViewport | 自研（aria-live） | **Radix Toast**（保留 useToast API） | P3b |
| kit.ActionLink | 手写 underline button | ui/Button text（DocTable 死代码仍引用则一并处理） | P3b |
| kit.PillTabs | 无引用 | 删除或并入 Chip | P3b |
| ui/table.tsx | 语义 `<table>` | **保持原生**（Radix 无表格原语） | — |
| Field `<label>` | 原生 label 已正确 | 保持；自定义控件用 Radix Label 关联（可选） | — |

### 明确保持原生（有理由的例外）
隐藏 `<input type=file>`（FileDrop 内部实现）；`<table>` 语义；`<a>/<Link>`；纯展示文本；landing 页（仅 canvas，无控件）；memory 页两个只读展示 span（可选升级为 disabled 语义组件）。

## 4. 防遗漏机制（先于后续阶段落地）

1. **`scripts/check_ui_primitives.py`**：扫描 `frontend/src`（排除 `components/ui/`、FileDrop 内部、table.tsx、landing 插图等白名单），发现 `<input|<select|<textarea|<dialog|role="switch"|role="tablist"` 即失败并列出 file:line。每阶段验收必须跑绿。
2. **`frontend/src/components/ui/README.md`**：唯一出口对照表（元素→ui 组件/Radix 原语），新增控件先查表。
3. 每阶段报告固定包含：审计脚本输出 + 明暗双主题截图 + 键盘走查。

## 5. 阶段划分与验收

| 阶段 | 内容 | 文件范围 | 验收 | 回滚 |
|---|---|---|---|---|
| **P0.5** | 审计脚本 + ui 对照表；跑出基线（必须与本表一致） | scripts/ + ui/README | 脚本能抓出当前剩余全部违规点 | 删脚本 |
| **P2b** | documents（FileDrop/SelectableRow/按钮）+ skills（SelectableRow/Switch） | DocUpload/DocList/SkillList + 新增 ui/FileDrop、ui/SelectableRow | 上传（选择+拖拽+键盘）、筛选/选择、启停；暗明截图；脚本绿（两页） | 按文件回退 |
| **P3a** | ToolDrawer→Dialog；MemoryConfirm→AlertDialog | ToolDrawer、MemoryConfirmModal | Esc/遮罩/焦点圈禁；抽屉动画；记忆确认回归 | 按文件 |
| **P3b** | Soon→Tooltip、Toast→Radix Toast、SourceInspector Tabs、WorkspaceHeader Toggle、布局按钮/Toggle、ActionLink、死代码核实 | 上述文件 | 逐件交互回归 + 全站暗明巡检 | 按文件 |
| **P4** | ChatInput（Textarea bare/Button）、MessageList/RetrievalStatus/InspectorMemory 等 | chat 组件 | composer 全态（空/输入/发送中/禁用）+ 键盘 + 截图 | 按文件 |
| **P5** | 全站回归 | — | 明暗×四视口截图、键盘、脚本绿、diff 核对 | 整体 revert |

依赖顺序：P0.5 → P2b → P3a → P3b → P4 → P5。P3b 的 Toast 为全局件，需单独验收。

## 6. 新增依赖预估

- P3a：`@radix-ui/react-alert-dialog`
- P3b：`@radix-ui/react-tooltip`、`@radix-ui/react-toast`、`@radix-ui/react-toggle`
- 其余无新增（Select/Switch/Tabs/Dialog/DropdownMenu 已装）
- 预估增量 gzip ≈ 15–20KB（分阶段实测记录）

## 7. 风险登记

1. **Toast 迁移**为全局行为（所有页面提示），失败面广 → 保留 useToast API，内部替换，单独阶段验收。
2. **ToolDrawer/Composer** 属复杂交互件，改动保持行为不变、只替换壳层，均有回滚点。
3. 共享 `kit.Tabs` 已迁移，Documents/Admin/Login 需在 P5 一并回归。
4. 布局与死代码核实：不删除文件（纪律），仅标注。


## 8. P0.5 交付记录（2026-11-29）

- 产出：`scripts/check_ui_primitives.py`（审计闸门）+ `frontend/src/components/ui/README.md`（唯一出口对照表）。
- 基线审计（`--list`）：**4 处硬违规**，与 §3 清单一致——
  1. `chat/ChatInput.tsx:40` 原生 textarea（P4）
  2. `documents/DocUpload.tsx:30` 原生 file input（P2b → FileDrop）
  3. `memory/MemoryToolbar.tsx:88` `role="tablist"` 误用于筛选胶囊组（P2b 改为 role="group"）
  4. `skills/SkillList.tsx:47` 手写 `role="switch"`（P2b → ui/Switch）
- 覆盖边界（如实声明）：正则闸门只覆盖**硬标记**（原生标签 + 显式 role）；`SourceInspector` 这类**无任何 role 的手写 tab** 无法被正则识别，由 §3 清单人工登记并在 P3b 迁移；迁移后新增 `<Tabs>` 引用可被后续审计复核。
- 使用：每阶段验收必须运行 `python3 scripts/check_ui_primitives.py`（非 `--list` 模式，违规退出码 1）。


## 9. 执行记录

| 阶段 | 状态 | 摘要 |
|---|---|---|
| P0.5 | ✅ 2026-11-29 | 审计脚本 + ui/README；基线 4 处硬违规 |
| P2b | ✅ 2026-11-29 | FileDrop/FilePickerButton/SelectableRow 落地；知识库与 Skill 收口 |
| P3a | ✅ 2026-11-29 | ToolDrawer→Dialog；确认弹窗→AlertDialog（遮罩不关闭、Esc=取消） |
| P3b | ✅ 2026-11-29 | Soon→Tooltip；Toast→Radix Toast；检查器 Tabs/专注 Toggle/导航按钮/主题 Toggle/会话行收口；ActionLink 移除 |
| P4 | ✅ 2026-11-29 | composer 换 Textarea(bare)+Button；示例问题/检查器文字按钮收口；**审计归零（退出码 0）** |
| P5 | ✅ 2026-11-29 | 7 页面×明暗双主题 1440 + 3 辅助视口：零横向溢出、零 console 错误；键盘走查（login 12 / chat 22 / memory 24 / documents 12）；审计退出码 0 |
