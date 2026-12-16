# 个人知识库实现与验收

本目录记录个人知识库（`/knowledge`）的设计与实现约定：

- `architecture-and-data-model.md`：页面 / 版本 / 分类 / 专题集 / 标签 / 导入批次 / RAG 影子文档数据模型
- `ui-ux.md`：界面与交互设计
- `ui-demo.html`：独立交互 Demo

## 已实现范围

### 后端

- 模型与迁移：`backend/app/models/knowledge.py`、`backend/migrations/versions/b8d9e0f1a2b3_knowledge_base.py`
- 服务：`backend/app/services/knowledge/`
  - `store.py`：页面、版本、标签、专题集读写
  - `taxonomy.py`：两级分类树、合并/归档、专题集
  - `classify.py`：优先复用现有分类的分类建议；新分类只作为候选项，必须人工确认
  - `preview.py`：发布前检查、版本冲突检测、预览载荷
  - `publish.py`：发布、放弃、归档、恢复、回滚状态机
  - `bundles.py` / `extract.py`：HTML 版本资源包、Markdown/HTML 文本抽取
  - `imports.py`：Markdown、单 HTML、HTML 专题包 zip 导入批次
  - `rag_sync.py`：仅同步当前已发布版本到 `documents`/`chunks` 影子索引，带 `page_id/version_id/section_anchor`
  - `chat_refs.py`：会话 `@` 知识页引用落库与上下文注入
- API：`backend/app/api/knowledge/personal_*.py`、`imports.py`，统一挂在 `/api/knowledge`
- 知识库结构调整：Agent 用 `manage_knowledge_taxonomy(action="submit_plan", operations=[...])` 一次提交整份方案（新建分类→批量归类→合并/删除分类→归档/恢复），只生成一张确认卡片；确认后事务内原子执行，用户也可在卡片中填写修改意见触发 Agent 重新规划。
- Agent 工具：`search_knowledge`、`list_knowledge_pages`、`read_knowledge_page`、`save_knowledge_page_draft`、`update_knowledge_page_meta`、`manage_knowledge_taxonomy`（仅登录用户；正文只生成 pending 草稿，元信息直接生效，新建/合并/删除分类与归档/恢复页面需会话内确认卡片）

### 前端

- 路由：`/knowledge`、`/knowledge/pages/:pageId`、`/knowledge/preview/:versionId`、`/knowledge/import`
- 导航：新增「知识库」；原 `/documents` 改名为「资料文档」
- 首页：分类树 / 专题集 / 标签筛选、状态页签、搜索、空态、新建 Markdown 页面
- 阅读页：Markdown 渲染（KaTeX）、HTML 隔离 iframe、待确认草稿提示、编辑信息、编辑 Markdown、版本历史与回滚、归档/恢复
- 全屏预览页：桌面/平板/手机视口切换、发布前检查、冲突提示、确认发布/放弃
- 导入向导：文件上传 → 逐页确认标题/摘要/标签/分类（新分类必须点击确认）→ 导入结果
- 主会话：`@` 菜单同时支持 Skill 与个人知识页；知识页 chips；Agent 知识页草稿回执卡片；RAG 知识页引用链接

## 本地手工验收步骤

1. 迁移数据库并启动服务：

   ```bash
   cd backend && alembic upgrade head
   ../.venv/bin/python -m uvicorn app.main:app --port 8001
   cd ../frontend && npm run dev
   ```

2. 打开 `http://127.0.0.1:5173/knowledge`：新建 Markdown 页面 → 预览页确认发布 → 返回阅读页确认状态为「已发布」。
3. 在阅读页编辑 Markdown 或让 Agent 修改 HTML/Markdown 页面：应生成「待确认」版本，预览确认前线上内容与 RAG 不变化。
4. 打开 `/knowledge/import`：分别导入 `.md`、单 `.html`、HTML 专题包 `.zip`；AI 建议新分类时必须先确认或选择「暂不分类」才能提交。
5. 登录用户在主会话输入 `@` 或点击工具栏「知识页」：可搜索并引用个人知识页；让 Agent 修改页面时应返回待确认草稿卡片，不直接发布。
6. 在预览页确认发布后，旧版本变为「已替代」，可在版本历史中预览或回滚；归档页面不再进入 RAG，恢复后重新索引当前线上版本。
7. 运行自动化校验：

   ```bash
   cd backend && ../.venv/bin/python -m pytest tests -q
   cd ../frontend && npm run build
   cd .. && python3 scripts/check_ui_primitives.py
   ```

   > 审计脚本当前仍有 3 处历史违规位于未改动的 `components/skills/SkillMentionMenu.tsx` 与 `pages/Skills.tsx`；本次新增文件无违规。
