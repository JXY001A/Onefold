# Onefold 知识库总体架构与数据模型

> 状态：方案设计稿（待确认后输出施工计划）
> 范围：个人知识库的沉淀、分类、版本、预览确认、主会话引用、RAG 检索
> 关联设计：[UI/UX 设计](./ui-ux.md)

## 1. 目标

### 1.1 产品目标

1. **解决 Agent 输出沉淀痛点**
   - 主会话中的回答、资料和 Agent 产物可以一键沉淀为知识页草稿；
   - 不再依赖手工搬运到桌面或散落的 Markdown/HTML 文件。

2. **统一管理 Markdown 与 HTML 知识页**
   - Markdown 页适合日常笔记与长文；
   - HTML 页适合交互图解、实验台和专题站点；
   - 两类页面共享同一套页面元信息、分类、版本、预览、发布和检索能力。

3. **AI 分类为主、人工确认兜底**
   - 内容入库时由模型判断应归入的现有分类；
   - 现有分类不合适时才提议新建分类，**新分类必须人工确认**；
   - 分类树保持克制：最多 2 层；细粒度信息交给标签与专题集。

4. **HTML 页面采用 Agent 修改 + 预览确认**
   - 不要求用户手写 HTML；
   - 用户用自然语言让 Agent 修改页面；
   - 修改生成待确认版本，用户在真实预览页检查后确认保存/发布；
   - 旧版本保留，可回滚。

5. **主会话与知识库打通**
   - 主会话通过 `@` 引用知识页提问；
   - 也可直接指定知识页让 Agent 修改；
   - 修改仍走预览确认流程，不静默覆盖线上内容。

6. **已发布知识页接入 RAG**
   - 仅已发布版本参与 RAG 检索；
   - 草稿、待确认预览、归档内容不参与默认检索；
   - 检索结果能精确引用页面、版本和章节锚点。

7. **可追溯、可回滚**
   - 每个确认版本不可变；
   - 记录来源对话/导入/Agent 修改记录；
   - 支持历史版本查看、对比与回滚。

### 1.2 非目标（第一版不做）

- 不做 Obsidian 替代品：不重写双链图谱、插件系统、Markdown 编辑器生态；
- 不做多人实时协同编辑、评论和权限协作流；
- 不做面向普通用户的 HTML 源码编辑器；HTML 修改主路径是 Agent；
- 不做全自动无确认发布；所有 AI 修改和新建分类都需要明确的确认动作；
- 第一版不引入独立搜索引擎，RAG 复用现有文档分块/向量/词法检索链路。

## 2. 总体架构

### 2.1 分层视图

```mermaid
flowchart TB
  subgraph Web["前端 Web（React 19 + Vite + Tailwind + Radix）"]
    KBHome["知识库首页<br/>/knowledge"]
    KBReader["知识页阅读器<br/>Markdown / HTML"]
    KBPreview["全屏预览页<br/>/knowledge/preview/:versionId"]
    ImportUI["导入向导<br/>Markdown / HTML / HTML 专题包"]
    CategoryUI["分类管理 / AI 分类确认"]
    ChatUI["主会话<br/>@ 知识页引用 / Agent 修改卡片"]
    VersionUI["版本历史 / 回滚"]
  end

  subgraph API["后端 API（FastAPI）"]
    KnowledgeAPI["/api/knowledge/*<br/>页面、分类、专题集、标签"]
    VersionAPI["版本 / 预览 / 确认发布 / 回滚"]
    ImportAPI["导入 / 资源包"]
    ChatRefAPI["会话知识页引用 / Agent 修改"]
  end

  subgraph Domain["领域服务"]
    PageSvc["知识页与版本服务"]
    TaxonomySvc["分类 / 专题集 / 标签 + AI 分类"]
    ImportSvc["导入解析 + 资源快照"]
    PreviewSvc["预览检查 + 冲突检测"]
    PublishSvc["发布 / 归档 / 回滚"]
    RagSync["RAG 索引同步"]
    ChatAgent["主会话 Agent 工具<br/>读页 / 建草稿 / 改草稿"]
  end

  subgraph Storage["存储与外部能力"]
    PG[("PostgreSQL<br/>页面 / 版本 / 分类 / 引用 / 索引元数据")]
    Files[("版本资源存储<br/>HTML、图片、CSS、JS bundle")]
    RAG[("现有 RAG 管线<br/>chunks / tsvector / pgvector / rerank")]
    LLM["模型服务<br/>分类建议 / 内容生成 / 修改"]
  end

  KBHome --> KnowledgeAPI
  KBReader --> KnowledgeAPI
  KBPreview --> VersionAPI
  ImportUI --> ImportAPI
  CategoryUI --> KnowledgeAPI
  ChatUI --> ChatRefAPI
  VersionUI --> VersionAPI

  KnowledgeAPI --> PageSvc
  KnowledgeAPI --> TaxonomySvc
  VersionAPI --> PreviewSvc
  VersionAPI --> PublishSvc
  ImportAPI --> ImportSvc
  ChatRefAPI --> ChatAgent

  PageSvc --> PG
  TaxonomySvc --> PG
  TaxonomySvc --> LLM
  ImportSvc --> Files
  ImportSvc --> PG
  PreviewSvc --> PG
  PreviewSvc --> Files
  PublishSvc --> PG
  PublishSvc --> RagSync
  RagSync --> RAG
  ChatAgent --> PageSvc
  ChatAgent --> PreviewSvc
  ChatAgent --> LLM
  Files --> PG
```

### 2.2 核心流程

#### 流程 A：对话/文件沉淀为知识页

```mermaid
flowchart LR
  A["主会话回答 / 文件 / 手动新建"] --> B["创建知识页草稿"]
  B --> C["AI 生成标题、摘要、分类建议、标签"]
  C --> D{"分类是否匹配现有分类?"}
  D -->|是| E["复用现有分类"]
  D -->|否| F["提议新分类<br/>等待人工确认"]
  E --> G["生成 pending 版本"]
  F --> G
  G --> H["全屏预览页<br/>真实效果 + 发布前检查"]
  H --> I{"用户确认?"}
  I -->|确认保存并发布| J["pending → published<br/>旧发布版本 → superseded"]
  I -->|继续修改| C
  I -->|放弃| K["pending → discarded"]
  J --> L["同步 RAG 索引<br/>仅索引 published 版本"]
```

#### 流程 B：主会话 `@` 知识页修改

```mermaid
sequenceDiagram
  participant U as 用户
  participant C as 主会话
  participant A as Agent
  participant K as 知识页服务
  participant P as 预览页
  participant R as RAG

  U->>C: 输入 @BM25 可交互图解 + 修改要求
  C->>K: 解析知识页引用（page_id + 当前发布版本）
  C->>A: 注入知识页内容与修改请求
  A->>K: 读取页面版本内容与资源
  A->>K: 创建/更新 pending 版本（不覆盖 published）
  K-->>C: 返回 pending version + 变更摘要
  C-->>U: 展示修改卡片 [查看预览] [继续修改] [放弃]
  U->>P: 打开全屏预览
  P->>K: 加载版本资源与发布前检查结果
  U->>P: 确认保存并发布
  P->>K: 发布 pending 版本
  K->>R: 下线旧版本索引，索引新版本
  K-->>C: 回执“已保存为新版本 v4”
```

#### 流程 C：RAG 检索与引用

```mermaid
flowchart LR
  Q["用户问题"] --> R["RAG 检索<br/>词法 ts_rank_cd + 向量 + RRF + rerank"]
  R --> RC["仅检索 published 版本<br/>过滤草稿 / 待确认 / 归档"]
  RC --> RS["返回命中片段<br/>page_id + version_id + anchor + snippet"]
  RS --> ANS["Onefold 回答 + 引用卡片"]
  ANS --> LINK["点击打开对应知识页章节"]
```

## 3. 数据模型

### 3.1 总体原则

1. **Page 与 Version 分离**：`page_id` 永久不变；每次确认产生不可变版本。
2. **Published 才是线上真相**：普通阅读与 RAG 只使用 `current_published_version_id`。
3. **Pending 是可预览候选**：同一页面同时最多一个待确认版本；未确认不覆盖线上。
4. **资源按版本快照**：HTML/CSS/JS/图片随版本保存在资源包中，回滚时整体恢复。
5. **分类是受控词表**：分类树最多 2 层；新分类经人工确认后创建；标签用于横向细化。
6. **RAG 是派生索引**：知识页是源数据，RAG chunks 是可重建的派生数据，始终携带页面和版本定位。

### 3.2 ER 图

```mermaid
erDiagram
  KNOWLEDGE_CATEGORIES ||--o{ KNOWLEDGE_CATEGORIES : parent
  KNOWLEDGE_CATEGORIES ||--o{ KNOWLEDGE_PAGES : contains

  KNOWLEDGE_PAGES ||--o{ KNOWLEDGE_PAGE_VERSIONS : has
  KNOWLEDGE_PAGES ||--o{ KNOWLEDGE_PAGE_SOURCES : traced_from
  KNOWLEDGE_PAGES ||--o{ KNOWLEDGE_PAGE_TAGS : tagged
  KNOWLEDGE_TAGS ||--o{ KNOWLEDGE_PAGE_TAGS : used_by

  KNOWLEDGE_COLLECTIONS ||--o{ KNOWLEDGE_COLLECTION_PAGES : groups
  KNOWLEDGE_PAGES ||--o{ KNOWLEDGE_COLLECTION_PAGES : belongs_to

  KNOWLEDGE_PAGE_VERSIONS ||--o| KNOWLEDGE_BUNDLES : uses_bundle
  KNOWLEDGE_BUNDLES ||--o{ KNOWLEDGE_BUNDLE_FILES : contains

  KNOWLEDGE_PAGES ||--o{ CONVERSATION_KNOWLEDGE_REFS : referenced_in
  KNOWLEDGE_PAGE_VERSIONS ||--o{ RAG_CHUNKS : indexed_as
```

### 3.3 核心表设计

#### `knowledge_categories` 分类

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | UUID PK | 分类 ID |
| `owner_key` | string | 归属用户；第一版个人知识库按用户隔离 |
| `parent_id` | UUID nullable FK | 父分类；`null` 为一级分类 |
| `name` | string | 分类名称 |
| `description` | text | 分类说明，供 AI 判断归类使用 |
| `aliases` | jsonb | 别名/同义词，防止重复建分类 |
| `sort_order` | int | 排序 |
| `status` | enum | `active` / `archived` |
| `created_by` | enum | `user` / `agent_confirmed` |
| `created_at` / `updated_at` | timestamptz | 时间 |

约束：

- 业务层强制深度 ≤ 2：`parent_id` 只能指向一级分类；
- 同一 `owner_key` 下同级分类名称唯一（规范化后）；
- 分类合并时迁移 `knowledge_pages.category_id`，保留审计记录；
- 不自动删除有页面引用的分类，只能归档或合并。

#### `knowledge_collections` 专题集

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | UUID PK | 专题集 ID |
| `owner_key` | string | 归属用户 |
| `title` | string | 如「数学必会必懂」 |
| `description` | text | 专题说明 |
| `kind` | enum | `manual` / `imported_html_package` |
| `status` | enum | `active` / `archived` |
| `created_at` / `updated_at` | timestamptz | 时间 |

`knowledge_collection_pages`：

| 字段 | 说明 |
|---|---|
| `collection_id` + `page_id` | 联合唯一 |
| `sort_order` | 专题内顺序 |
| `added_at` | 加入时间 |

#### `knowledge_tags` 与 `knowledge_page_tags`

- `knowledge_tags`: `id`, `owner_key`, `name`, `normalized_name`, `created_at`
- `knowledge_page_tags`: `page_id`, `tag_id`, `source`（`user` / `agent`）

标签不与分类树混用：分类回答“主要放哪”，标签回答“还涉及什么”。

#### `knowledge_pages` 知识页主表

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | UUID PK | 永久页面 ID，不随版本变化 |
| `owner_key` | string | 归属用户 |
| `title` | string | 当前展示标题 |
| `summary` | text | 一句话摘要 |
| `format` | enum | `markdown` / `html` |
| `category_id` | UUID nullable FK | 主分类 |
| `status` | enum | `inbox` / `draft` / `published` / `archived` |
| `visibility` | enum | `private` / `public` |
| `current_published_version_id` | UUID nullable FK | 当前线上版本 |
| `pending_version_id` | UUID nullable FK | 当前待确认版本，最多 1 个 |
| `cover_asset_id` | UUID nullable | 可选封面 |
| `created_at` / `updated_at` | timestamptz | 时间 |
| `published_at` / `archived_at` | timestamptz nullable | 状态时间 |

约束：

- 正式阅读页面永远读取 `current_published_version_id` 指向的版本；
- `pending_version_id` 仅供预览/确认；不能直接对外可见；
- 归档后保留版本与历史，但不参与默认 RAG 检索。

#### `knowledge_page_versions` 页面版本表

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | UUID PK | 版本 ID |
| `page_id` | UUID FK | 所属知识页 |
| `version_no` | int | 页内递增版本号：1,2,3… |
| `base_version_id` | UUID nullable FK | 基于哪个版本修改 |
| `status` | enum | `pending` / `published` / `superseded` / `discarded` |
| `content_type` | enum | `markdown` / `html` |
| `markdown_content` | text nullable | Markdown 源文 |
| `bundle_id` | UUID nullable FK | HTML 资源包/入口 |
| `html_entry_path` | string nullable | HTML 入口文件，如 `index.html` |
| `meta_snapshot` | jsonb | 该版本创建时的标题/摘要/分类/标签/专题集快照 |
| `change_summary` | text | Agent/用户修改摘要 |
| `preflight_json` | jsonb | 发布前检查结果 |
| `created_by_type` | enum | `user` / `agent` / `import` |
| `source_conversation_id` | UUID nullable | 来源会话 |
| `source_run_id` | UUID nullable | 来源运行 |
| `source_message_id` | UUID nullable | 来源消息 |
| `source_import_id` | UUID nullable | 来源导入批次 |
| `confirmed_by` / `confirmed_at` | string / timestamptz nullable | 确认发布信息 |
| `created_at` | timestamptz | 创建时间 |

约束：

- 已确认版本不可原地修改；任何修改生成新版本；
- 同一 `page_id` 最多一个 `pending` 版本（服务层 + 唯一部分索引保证）；
- `(page_id, version_no)` 唯一。

#### `knowledge_bundles` 与 `knowledge_bundle_files` 资源包

用于 HTML 知识页与 HTML 专题包：

- `knowledge_bundles`：`id`, `owner_key`, `root_entry`, `created_at`
- `knowledge_bundle_files`：`id`, `bundle_id`, `path`, `mime`, `size`, `sha256`, `storage_key`

规则：

- 资源按版本引用，不能直接覆盖旧版本文件；
- 导入专题包创建一个共享资源包；修改某一页时生成新的 bundle 快照（copy-on-write）；
- 预览通过版本专属资源路由加载，互不污染；
- 删除/清理按版本引用计数和保留策略执行。

#### `knowledge_page_sources` 来源追溯

| 字段 | 说明 |
|---|---|
| `id` | UUID |
| `page_id` / `version_id` | 关联页面与版本 |
| `source_type` | `conversation` / `message` / `attachment` / `import_batch` / `manual` |
| `source_id` | 对应实体 ID |
| `created_at` | 记录时间 |

用于页面详情展示“来源对话/导入文件”，也用于对话中的沉淀回执。

#### `conversation_knowledge_refs` 主会话引用

| 字段 | 说明 |
|---|---|
| `id` | UUID |
| `conversation_id` / `run_id` / `message_id` | 来源会话位置 |
| `page_id` | 被引用知识页 |
| `version_id` nullable | 引用时使用的版本（默认当前发布版） |
| `ref_mode` | `reference` / `edit_base` |
| `created_at` | 时间 |

作用：

- 记录主会话中 `@` 引用了哪篇知识页；
- `edit_base` 版本用于判断确认发布时是否存在并发冲突。

#### `knowledge_import_batches` 导入批次

| 字段 | 说明 |
|---|---|
| `id` | UUID |
| `owner_key` | 归属用户 |
| `kind` | `markdown` / `html` / `html_package` |
| `filename` / `status` | 文件名与解析状态 |
| `detected_pages` | 识别到的页面数量 |
| `target_collection_id` | 可选目标专题集 |
| `error` | 失败信息 |
| `created_at` / `updated_at` | 时间 |

#### RAG 派生索引

复用 Onefold 现有 RAG 管线（`documents` → `chunks` → `embedding` / `search_text` / 词法+向量检索），发布时把知识页版本同步为内部 RAG source：

- `documents` 侧：标记 `source_kind='knowledge_page'`、`source_page_id`、`source_version_id`；
- `chunks` 侧：记录 `page_id`、`version_id`、`section_anchor`、`heading_path`；
- `chunks.text/search_text/embedding` 由已发布版本内容生成；
- 只有已发布版本有有效索引；草稿、pending、discarded、archived 不进入检索；
- 页面发布新版本时：下线旧版本 chunks，新版本重新切分/embedding；失败时旧索引继续可用（可重试）。

### 3.4 状态机

#### 页面状态

```mermaid
stateDiagram-v2
  [*] --> inbox: 对话沉淀 / 导入草稿
  inbox --> draft: 开始编辑/归类
  inbox --> published: 预览确认并发布
  draft --> published: 预览确认并发布
  published --> archived: 归档（移除默认检索）
  archived --> published: 恢复发布
  archived --> draft: 恢复为草稿
  draft --> archived: 归档
```

#### 版本状态

```mermaid
stateDiagram-v2
  [*] --> pending: AI 生成 / 导入 / Agent 修改
  pending --> discarded: 放弃/被新候选替代
  pending --> published: 人工确认发布
  published --> superseded: 新版本发布
  published --> archived_version: 归档/下线
  superseded --> published: 回滚（重新发布旧版本）
```

### 3.5 关键一致性规则

1. **发布确认检查**
   - 确认发布前校验 `base_version_id` 是否仍等于页面当前发布版本；
   - 若页面在预览期间已被更新，拒绝覆盖并提示重新生成预览。
2. **一页一待确认**
   - 同一页面只保留一个 `pending` 版本；继续修改更新该候选版本或丢弃后新建。
3. **RAG 只读发布态**
   - RAG 查询强制过滤 `source_kind='knowledge_page'` 的 `published` 版本；
   - 归档/删除页面同步隐藏或清理索引。
4. **分类克制**
   - 新分类只能通过 `knowledge_categories` 显式创建；
   - 创建前必须检查同级名称与别名重复；
   - 标签不允许自动提升为分类。
5. **HTML 资源隔离**
   - 每个版本资源包独立存储；
   - 预览与线上隔离，iframe 隔离渲染，避免影响主站样式和脚本。

## 4. 模块边界与接口轮廓

### 4.1 前端模块

- 知识库首页：分类/专题集/标签/搜索/收件箱/草稿/归档
- 知识页阅读器：Markdown 渲染 + HTML 隔离预览
- 全屏预览页：版本预览、变更摘要、发布前检查、确认/放弃
- 导入向导：文件/专题包上传、页面树、元信息与分类确认
- 分类管理：新建（人工确认）、重命名、合并、归档
- 版本历史：版本列表、预览、回滚
- 主会话：`@` 知识页选择器、引用 chips、Agent 修改结果卡片

### 4.2 后端接口轮廓（领域级）

- `GET /api/knowledge/pages`：按分类/专题集/标签/状态/搜索词查询
- `POST /api/knowledge/pages`：手动创建或从会话创建草稿
- `GET /api/knowledge/pages/{page_id}`：阅读当前发布版（或指定版本）
- `PATCH /api/knowledge/pages/{page_id}`：更新标题/摘要/分类/标签/可见性
- `GET /api/knowledge/pages/{page_id}/versions`：版本历史
- `POST /api/knowledge/pages/{page_id}/versions/{version_id}/preview`：生成/读取预览
- `POST /api/knowledge/pages/{page_id}/versions/{version_id}/publish`：确认发布
- `POST /api/knowledge/pages/{page_id}/versions/{version_id}/discard`：放弃候选版本
- `POST /api/knowledge/pages/{page_id}/versions/{version_id}/restore`：回滚
- `GET /api/knowledge/categories` / `POST` / `PATCH` / `POST .../merge`
- `GET /api/knowledge/collections` / `POST`
- `POST /api/knowledge/imports`：Markdown/HTML/专题包导入
- `GET /api/knowledge/preview/{version_id}`：预览资源入口（权限校验）
- 会话侧：解析 `@` 知识页引用、生成修改候选版本、确认发布回执

### 4.3 Agent 工具边界

- `search_knowledge`：RAG 内容检索与引用（问答用，只检索已发布版本）
- `list_knowledge_pages`：管理视角分页/筛选页面元信息（分类 ID、标签、专题集、状态、版本）
- `read_knowledge_page`：读取页面当前发布版/指定版本内容与元信息
- `save_knowledge_page_draft`：新建页面或基于现有版本生成 pending 版本（不直接发布）
- `update_knowledge_page_meta`：批量直接更新标题/摘要/分类/标签/可见性/专题集（只能选已有分类）
- `manage_knowledge_taxonomy`：查看/管理分类、专题集与页面归档/恢复；新建/合并/删除分类、归档专题集、归档/恢复页面会生成 `knowledge_actions` 待确认记录，用户在会话流点击确认按钮后才执行
- 禁止 Agent 直接发布正文版本；正文发布必须由用户在会话右侧预览确认。

## 5. RAG 索引与检索契约

### 5.1 内容抽取规则

- **Markdown 页**：按标题层级/段落切分；标题路径重复写入检索文本；表格保留文本结构；代码块保留可检索文本。
- **HTML 页**：仅抽取主内容区文本（标题、正文、列表、表格、图注、交互图说明），排除导航、按钮、脚本、样式和隐藏控件；每段记录章节锚点。
- **专题包**：每页独立抽取和索引，但共享专题集与权限；目录页作为专题概览。
- **交互图**：图本身不进入文本索引；其标题、正文说明、结论文字、操作提示进入索引；重要交互页需在正文中提供文字版说明。

### 5.2 引用返回

```json
{
  "page_id": "uuid",
  "version_id": "uuid",
  "title": "BM25 原理与公式",
  "category": "数学基础 / 检索基础",
  "anchor": "idf-rare",
  "snippet": "IDF 表示词的稀有度……",
  "url": "/knowledge/pages/{page_id}#idf-rare"
}
```

### 5.3 索引同步

- 发布确认成功后异步/同步触发索引构建；
- 索引记录绑定 `page_id + version_id`；
- 回滚后重新索引被恢复的版本，并下线被替代版本；
- 索引失败不回滚已发布页面，但要在版本上标记 `index_status` 并允许重试；
- 删除/归档页面时下线索引；恢复后重建。

## 6. 权限与安全边界

- 知识页归属按 `owner_key` 隔离；`visibility=private` 仅本人可用；
- 后续支持 `public` 时，公共页可进入公共知识库与 RAG，但个人页不得被检索越权；
- 预览资源、HTML iframe 使用隔离沙箱，脚本不能访问主站 DOM、Cookie、本地存储；
- 导入专题包限制文件数量、总体大小、路径穿越与危险资源类型；
- 所有发布、回滚、分类合并、删除操作写审计记录；
- 凭据、对话敏感数据不进入 HTML 资源或公开索引。

## 7. 待确认点（确认后进入施工计划）

1. **现有 `/documents` 关系**
   - 建议：新增主入口 `/knowledge` 管理知识页；现有 `/documents` 更名/保留为「资料文档」入口（或作为知识库内的「文档资料」页签），原有上传文档 RAG 能力不丢。
2. **HTML 预览默认形态**
   - 建议：全屏独立预览页，HTML 用隔离 iframe 真实渲染，桌面/平板/手机宽度切换。
3. **版本保留策略**
   - 建议：所有已确认版本永久保留（可归档），被丢弃的 pending 版本保留元数据但可清理资源包。

> 本文件只定义目标、架构与数据模型；确认后再输出施工计划、接口拆分、迁移方案和验收步骤。
