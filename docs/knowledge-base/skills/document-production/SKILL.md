---
name: document-production
description: 为 Onefold 个人知识库生产知识总结页面。适用于用户要求整理知识、写专题总结、做交互式图解、沉淀对话内容为知识页，或修改已有知识页正文时。默认输出单文件自包含 HTML（CSS/JS/SVG/图片全部内联、支持暗色主题、无站点导航杂项），也可按需输出 Markdown。
version: v1.0.0
short_description: 为 Onefold 生产单文件知识页
---

# 单文件知识页生产规范

为 Onefold 个人知识库生产可直接发布的单文件知识页。默认使用 **单文件自包含 HTML**；纯文字知识可用 **Markdown**。

## 一、内容结构

按“先结论、后推导、再动手”组织，避免空话：

1. 标题与一句话摘要
2. 速查表 / 最小结论（先给答案）
3. 核心概念（首次出现的术语用一句话定义）
4. 公式与推导：数学符号首次出现标注读音或含义，公式用 LaTeX（Markdown）或清晰 SVG/内联 MathJax（HTML）
5. 例子、对比表或算例
6. 交互实验（可选但推荐）：一个核心模型，用滑块 / 情景按钮 / 图表演示一个直观变量
7. 坑清单：常见误解与边界条件
8. 最小结论：3~5 条可背诵要点

写作要求：
- 默认中文；术语保留英文原文，首次出现可括注。
- 数字、公式、单位、结论必须自洽；不确定处明确写“假设 / 范围”。
- 不输出站点式导航、目录跳转、相关阅读、返回按钮、页脚、主题切换按钮。

## 二、HTML 硬性规范（单文件自包含）

1. **必须单文件**：一个 `.html` 包含全部内容，不依赖任何额外文件。
   - 禁止 `assets/`、相对路径资源、外部 `<link rel="stylesheet">`、外部 `<script src>`、远程图片/字体。
   - CSS 写入 `<style>`，JS 写入 `<script>`；图片/SVG/小字体转 data URI 或内联 SVG。
   - 不发起网络请求（禁止 fetch/CDN/在线字体/外部 MathJax）。
2. **主题自动跟随应用**：
   - 根节点：`<html lang="zh-CN" data-theme="light">`。
   - 同时在 `:root` 定义浅色变量、在 `[data-theme="dark"]` 定义暗色变量；预览会自动把 `data-theme` 改成应用当前主题。
   - 禁止页内主题切换按钮；不要用 `prefers-color-scheme` 覆盖应用传入的 `data-theme`。
   - 标准颜色变量（与现有数学专题一致，可扩展但保持同名）：

```css
:root {
  color-scheme: light;
  --bg: #f4f5f7; --surface: #ffffff; --fg: #1b1f24; --muted: #667085;
  --border: #e3e6eb; --accent: #4f6ef7; --code-bg: #f1f3f7;
  --grid: rgba(27, 31, 36, 0.10); --axis: rgba(27, 31, 36, 0.30);
  --v1: #3b6ef5; --v2: #e8890c; --v3: #0f9d76; --v4: #8b5cf6;
  --shadow: 0 1px 2px rgba(16, 24, 40, .05), 0 10px 28px rgba(16, 24, 40, .06);
  --radius: 14px;
}
[data-theme="dark"] {
  color-scheme: dark;
  --bg: #0f1216; --surface: #161a20; --fg: #e7ebf0; --muted: #9aa4b2;
  --border: #2a313b; --accent: #7c93ff; --code-bg: #1d232b;
  --grid: rgba(231, 235, 240, 0.10); --axis: rgba(231, 235, 240, 0.30);
  --v1: #6b8cff; --v2: #f2a93b; --v3: #34c99a; --v4: #a78bfa;
  --shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 12px 32px rgba(0, 0, 0, .35);
}
```

3. **布局与屏效**：
   - 预览运行在 iframe 中，内容优先：`body` 使用 `var(--bg)` / `var(--fg)`，左右内边距 12~16px，正文自适应宽度，不要留出为站点导航准备的大边距。
   - 兼容 375 / 768 / 1024 / 1440 宽度，无横向溢出；表格和公式外层可横向滚动。
   - 全屏预览时只剩内容本身，不要自带顶栏/返回/目录锚点；正文从 H1 直接开始或保留简洁标题区。
   - 只保留与知识解释直接相关的交互：滑块、情景按钮、参数切换、重置/抽签。不要保留页面跳转、返回、导航锚点、主题切换、页脚链接、TOC 点击。
   - 完整外部链接（`https://...`）可保留；内部 `.html` 链接与 `#anchor` 链接改成纯文本。
4. **可访问性与健壮性**：
   - 交互控件必须是 `<button>` / `<input>` 等语义元素，带可见文字或 `aria-label`；支持键盘与 focus-visible；触控目标不拥挤。
   - 动画遵循 `prefers-reduced-motion`；不要让动画阻塞阅读或自动滚动。
   - 脚本包裹在 IIFE 中，元素不存在时静默跳过；不访问 `parent` / `top` / `localStorage` / 宿主页面；不依赖网络。
   - 所有交互计算结果在浏览器本地实时计算，初始状态必须是可读的完整示例。
5. **体积控制**：
   - 优先原生 CSS/JS/SVG/Canvas；公式多时可用内联 MathJax（`tex-svg.js`），但不要重复引入多份大库；不要内嵌无用的 base64 大资源。

## 三、Markdown 规范（无交互时的默认选择）

- 使用清晰层级：`#` 标题、`##` 分节、`###` 小节；表格只用于对比数据，树形结构用缩进列表。
- 数学统一 LaTeX：行内 `$...$`，独立公式 `$$...$$`。
- 代码块标注语言；结论、公式、步骤保持短句可扫读。
- 不依赖额外文件或远程图片。

## 四、最小 HTML 骨架

```html
<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>页面标题</title>
<style>
  :root { --bg:#f4f5f7; --surface:#fff; --fg:#1b1f24; --muted:#667085; --border:#e3e6eb; --accent:#4f6ef7; --code-bg:#f1f3f7; }
  [data-theme="dark"] { --bg:#0f1216; --surface:#161a20; --fg:#e7ebf0; --muted:#9aa4b2; --border:#2a313b; --accent:#7c93ff; --code-bg:#1d232b; }
  * { box-sizing: border-box; }
  body { margin:0; padding:16px 12px 40px; background:var(--bg); color:var(--fg); font:15px/1.75 system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
  main { max-width: 1100px; margin: 0 auto; }
  h1 { font-size: 28px; line-height: 1.3; margin: 0 0 8px; }
  h2 { font-size: 20px; margin: 32px 0 12px; }
  .lede, .muted { color: var(--muted); }
  .card { background:var(--surface); border:1px solid var(--border); border-radius:14px; padding:16px; }
  .table-scroll { overflow-x:auto; }
  table { width:100%; border-collapse:collapse; background:var(--surface); }
  th, td { padding:8px 10px; border-bottom:1px solid var(--border); text-align:left; }
  code { background:var(--code-bg); padding:1px 5px; border-radius:5px; font-family:ui-monospace, "SFMono-Regular", Consolas, monospace; }
  button, input[type="range"] { font: inherit; }
  button { cursor:pointer; min-height:36px; border:1px solid var(--border); background:var(--surface); color:var(--fg); border-radius:999px; padding:6px 14px; }
  button:hover { border-color: var(--accent); color: var(--accent); }
  .lab { margin-top:16px; }
</style>
</head>
<body>
<main>
  <h1>页面标题</h1>
  <p class="lede">一句话说明这篇知识页解决什么问题。</p>
  <section id="cheatsheet">...</section>
  <section id="concept">...</section>
  <section id="lab" class="card lab">...</section>
  <section id="pitfalls">...</section>
  <section id="conclusion">...</section>
</main>
<script>
(function () {
  "use strict";
  // 仅实现知识示例所需交互；所有初始状态可直接阅读
})();
</script>
</body>
</html>
```

## 五、写入 Onefold 知识库

- 新建页面：调用 `save_knowledge_page_draft`（不传 `page_id`），HTML 用 `format="html"` 且只传完整自包含 `html_content`；Markdown 传 `markdown_content`。
- 修改已有页面：先 `read_knowledge_page` 读取最新版本，再调用 `save_knowledge_page_draft` 并传 `page_id`、`base_version_id`。
- 分类/标签/标题/摘要：用 `update_knowledge_page_meta` 直接生效，分类只能选已有 `category_id`；需要新分类时先向用户确认再走 `manage_knowledge_taxonomy` 确认卡片。
- 只生成 pending 草稿，必须提醒用户在会话右侧预览确认发布；**不要声称已发布**，不要绕过预览。

## 六、交付前自检

- [ ] 单文件：无 `assets/`、无外部 `<link>`/`<script src>`/远程图片/字体/CDN。
- [ ] 包含 `:root` 与 `[data-theme="dark"]` 两套变量，暗色可读。
- [ ] 无顶栏、返回按钮、主题切换、页脚、TOC 跳转、相关阅读等站点交互。
- [ ] 无相对页面链接/锚点跳转；外链为完整 `https://` 时可保留。
- [ ] 375px 宽度无横向滚动，表格/公式可滚动。
- [ ] 交互只围绕知识模型，初始状态完整可读，无报错。
- [ ] 内容结论、公式、示例自洽；没有编造数据。
