# Onefold Skill 系统：两层目录、会话选择与安全执行

> 版本：2026-12-14  
> 状态：P0/P1 已实现（目录、会话选择、缓存安全、文件工具、Docker 沙箱、GitHub 安装、@ 选择器）  
> 代码为准：与实现冲突时，以 `backend/app/services/skills/`、`backend/app/sandbox_runner/` 为准。

## 1. 目标

Skill 系统解决四件事：

1. 用户可以把可复用能力以 `SKILL.md` / zip 包导入。
2. Skill 分个人与公共两层：个人仅 owner 可见，公共全员可用。
3. 当前会话可以单独选择启用哪些 Skill，且中途增删不破坏 prompt 前缀缓存。
4. Skill 可以携带脚本；代码只允许在隔离沙箱中执行，文件读写限制在安全目录。

## 2. 权限口径

| 类型 | 可见 | 创建 | 管理 | 执行 |
|---|---|---|---|---|
| 个人 Skill | 仅 owner | 所有登录用户（最多 10 个） | owner | owner |
| 公共 Skill | 所有登录用户 + 游客 | 仅 admin/superadmin | 仅 admin/superadmin | 所有选择者 |

- 游客不能创建/管理 Skill，但可以选择公共 Skill、读取其文件并运行其自带脚本。
- 游客不能使用通用 `run_code` / `write_file`，只能执行公共 Skill 的 `scripts/`。
- 公共 Skill 的启停是全局发布状态；普通用户只调整自己的会话选择。
- 同名规则：个人按 `(owner_key, name)` 唯一，公共按 `name` 全局唯一；个人与公共可同名，靠稳定 `skill_id` 区分。

## 3. 总体架构

```mermaid
flowchart LR
  subgraph Browser
    SkillsUI["Skills 页"]
    ChatUI["聊天页 + SkillPicker"]
  end

  subgraph API["FastAPI app"]
    SkillAPI["/api/skills"]
    ConvAPI["/api/conversations/{id}/skills"]
    ChatAPI["/api/chat"]
    Runtime["AgentRuntime"]
    FileTools["read_file / write_file / list_files"]
    SandboxTool["run_code / run_skill_script"]
    SandboxClient["sandbox client"]
  end

  subgraph Data
    DB[("PostgreSQL")]
    SkillFiles[("data/skills/<id>")]
    Workspaces[("data/workspaces/<conversation>")]
  end

  subgraph Runner["sandbox-runner"]
    RunnerAPI["内部 HTTP /run"]
    DockerSock[("docker.sock")]
  end

  subgraph Box["一次性 Docker 容器"]
    PyBox["python:3.12-slim"]
    NodeBox["node:20-slim"]
  end

  SkillsUI --> SkillAPI --> DB
  ChatUI --> ConvAPI --> DB
  ChatUI --> ChatAPI --> Runtime
  Runtime --> FileTools --> SkillFiles
  FileTools --> Workspaces
  Runtime --> SandboxTool --> SandboxClient --> RunnerAPI
  RunnerAPI --> DockerSock
  DockerSock --> PyBox
  DockerSock --> NodeBox
  PyBox -. "rw" .-> Workspaces
  PyBox -. "ro" .-> SkillFiles
  NodeBox -. "rw" .-> Workspaces
  NodeBox -. "ro" .-> SkillFiles
```

边界：

- API 进程不持有 Docker socket。
- Docker socket 只在 `sandbox-runner`，runner 不接公网、不带 DB/JWT 凭据。
- 子容器只挂载当前会话 workspace（rw）和当前选中 Skill 目录（ro），不挂载整个 data。
- 执行失败直接返回工具错误，不允许回退到宿主机。

## 4. 数据模型

### 4.1 Skill 目录

`skills` 关键字段：

- `owner_key`：个人 Skill 的 owner；公共为空
- `created_by`：发布者；公共为管理员
- `visibility`：`personal / public`
- `description`：注入 header，≤500 字
- `summary`：选择弹窗的一句话中文简介（展示≤25 字）；导入时可取 frontmatter 的 `short_description` / `summary` / `tagline`，缺省取 description 首句截断
- `status`：`active / deleted`
- `has_script`、`script_runtimes`、`unsupported_scripts`
- `content_hash`、`size`
- `path`：包目录，`data/skills/<skill_id>/`

存储布局：

```text
data/skills/<skill_id>/
  SKILL.md
  scripts/run.py
  scripts/run.sh
  scripts/run.js
  resources/...
```

### 4.2 会话选择

`conversation_skills`：当前会话选中的 Skill（live 集合）。

`conversation_skill_changes`：会话内增删台账。

`conversations`：

- `skills_snapshot JSONB`：首轮冻结的 Skill 目录 header，以及当时的手动指定列表
- `skills_snapshot_at`
- `skills_initialized`
- `skill_changes_seen_seq`

### 4.3 header 与正文

默认进入首份快照的是 header：

- 名称
- 个人/公共
- 版本
- 文件路径 `/skills/<id>/SKILL.md`
- description
- 脚本目录提示

不设数量硬上限。正文不注入，模型通过 `read_file` 读取。

## 5. 缓存安全

```mermaid
flowchart TB
  History["历史轮次"] --> Prefix["稳定前缀"]
  Header["skills_snapshot<br/>名称/描述/路径"] --> Prefix
  Prefix --> Model["模型请求"]
  Delta["skills_changed 尾注"] --> Model
  Query["当前问题"] --> Model

  Change["会话增删 Skill"] --> Live["conversation_skills"]
  Change --> Ledger[("conversation_skill_changes")]
  Ledger --> Delta
  Cursor["skill_changes_seen_seq"] --> Delta

  First["首次会话"] --> Header
  Change -. "绝不修改" .-> Header
```

规则：

1. 新会话默认加载所有已启用可见 Skill 的 header，作为“可匹配目录”，但**不强制选中**。
2. 只有用户通过 `@` 手动指定的 Skill 才进入 `conversation_skills`，作为“明确要求使用”的 Skill；模型优先使用它们。没有手动指定时，模型按用户意图匹配目录里的 Skill，不匹配则正常回答。
3. 显式选择空集合也会标记 `skills_initialized=true`，不会回退默认。
4. 首轮生成 `skills_snapshot` 后，增删只写 live 集合和台账。
5. 下一轮在尾部注入 `skills_changed`；旧 header 留在前缀，尾注声明新增/移除。
6. 移除后 `read_file` / `run_skill_script` 按 live 目录立即拒绝。
7. 游标只在 Run `DONE` 时推进；失败/取消下轮仍能看到变更。
8. 工具 schema 不随 Skill 数量变化，否则 tools 数组也会破缓存。

## 6. 通用工具

| 工具 | 登录用户 | 游客 | 说明 |
|---|---|---|---|
| `read_file` | 是 | 仅 `/skills` | 读文本，行号、1MB/5000 行截断 |
| `list_files` | 是 | 仅 `/skills` | 列目录，最多 200 项 |
| `write_file` | 是 | 否 | 仅 `/workspace`，≤1MB |
| `run_code` | 是 | 否 | Python / bash / Node |
| `run_skill_script` | 是 | 仅选中公共 Skill | `scripts/` 下 `.py/.sh/.js/.mjs/.cjs` |

虚拟路径：

```text
/workspace/...        → data/workspaces/<conversation_id>/...   rw
/skills/<skill_id>/... → data/skills/<skill_id>/...             ro
```

安全校验：

1. 拒绝绝对宿主路径、`~`、NUL、反斜杠、`..`。
2. 逐级 `O_NOFOLLOW` 打开目录和文件。
3. 拒绝任何 symlink；写文件使用同目录临时文件 + `os.replace`。
4. 文件工具不暴露宿主绝对路径。
5. Skill 导入时拒绝 zip 逃逸、symlink、超大小/条目。
6. 代码可以在 workspace 内创建 symlink，文件工具不会跟随。

## 7. Docker 沙箱

> 完整方案（架构图、基础镜像预装能力、部署发布与升级路线）见 `docs/sandbox-design.md`。

### 7.1 服务

- 独立 `sandbox-runner`，与 app 同镜像，入口 `python -m app.sandbox_runner`。
- 只挂载 docker socket 与宿主机 `data` 绝对路径（runner 需要把同一路径交给子容器；runner 自身不接公网、不带 DB/JWT 凭据）。
- 内部 HTTP + `SANDBOX_RUNNER_TOKEN`，不发布公网端口。
- 单并发队列，排队超时；`FOR UPDATE` 不需要，runner 内部信号量即可。

### 7.2 子容器

```text
--rm --name onefold-sbx-<uuid>
--network none --read-only --ipc none --init
--tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m
--memory 256m --memory-swap 256m --cpus 0.5
--pids-limit 64 --cap-drop ALL
--security-opt no-new-privileges
--user 10001:10001
--ulimit nofile=128:128 --ulimit fsize=16m:16m --ulimit core=0
-e HOME=/tmp -e PYTHONDONTWRITEBYTECODE=1
-v <workspace>:/workspace:rw
-v <skill>:/skills/<id>:ro
-w /workspace
```

- Python/bash 默认用 `onefold-sandbox:py312`（`sandbox/Dockerfile` 构建），Node 用 `node:20-slim`。
- 沙箱 Python 基础镜像预装轻量离线库：Pillow、pypdf/pdfplumber、python-docx、openpyxl、python-pptx、beautifulsoup4/lxml、markdown、jinja2、pyyaml、tabulate，系统含 poppler-utils（pdftotext/pdftoppm）；不含 OCR/视觉/大模型依赖，图片识别走宿主 `analyze_image` / `read_attachment`。
- `run_code` 把代码写入 workspace 临时文件后执行，不把代码拼进 shell。
- `run_skill_script` 执行 `/skills/<id>/scripts/...`，带参数列表。
- 每次一次性容器，`finally` 强制 `docker rm -f`；超时也清理。
- 游客使用临时 `/workspace` tmpfs，执行结束即销毁。
- 日志有大小上限；stdout/stderr 截断后返回，完整日志写入用户 workspace。
- 每用户/游客有小时执行次数限制；workspace 有 50MB 配额和 30 天清理。

## 8. 安全边界

强化 Docker 能挡住常见危险操作，但不是绝对安全：

| 风险 | 保护 | 残余风险 |
|---|---|---|
| 删除/改写宿主文件 | 只读根、只挂 workspace、文件工具虚拟路径 | workspace 内文件可被脚本改写 |
| 读取 .env/DB/SSH | 子容器不注入环境变量、不挂宿主敏感目录 | Docker/宿主被攻破后可读 |
| 联网外传 | `--network none` | 内核/Docker 漏洞 |
| 提权 | 非 root、cap-drop ALL、no-new-privileges、seccomp/AppArmor | 宿主内核 0day/容器逃逸 |
| fork bomb | pids/CPU/内存/超时 | 仍可能拖慢宿主机 |
| 磁盘写满 | fsize、workspace 配额、文件工具限制 | bind mount 无硬磁盘配额 |
| 跨会话读取 | 按 conversation 隔离 | 同 workspace 内文件可互相读 |
| Docker socket | 只在 runner、不接公网、不带凭据 | runner 被攻破等于宿主 root |
| Skill 提示注入 | Skill 正文标注为资料、系统规则优先 | 模型仍可能被诱导调用工具 |

结论：当前方案适合“管理员发布公共脚本 + 用户个人脚本”的阶段性场景；若未来开放非管理员发布公共脚本，或要求强隔离，应升级 gVisor、独立沙箱主机或 microVM。

## 9. API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/skills?visibility=all` | 可见 Skill |
| POST | `/api/skills/import` | `.md/.zip`；public 仅管理员 |
| POST | `/api/skills/import/github` | 从 GitHub 仓库/tree/blob 安装 |
| PATCH | `/api/skills/{id}` | 启停；个人 owner、公共管理员 |
| DELETE | `/api/skills/{id}` | 软删除 |
| GET | `/api/conversations/{id}/skills` | 当前手动选择 / 可用目录；新会话默认手动选择为空 |
| PUT | `/api/conversations/{id}/skills` | 全量替换选择并写台账 |
| POST | `/api/chat` | 新会话可带 `skill_ids` |

## 9.1 GitHub 安装与 Agent 工具

- `install_github_skill(url)`：Agent 工具，只接受 GitHub URL。
- 下载使用 `codeload.github.com` 单次 tar.gz，避免逐文件 API 限流。
- 自动定位 `SKILL.md` 所在目录；多个候选返回目录列表，要求 tree URL。
- 安装成功后自动加入当前会话；快照不变，下一次对话通过 `skills_changed` 尾注生效。
- 游客调用返回注册提示；普通用户受 10 个额度限制，admin 不限。

## 10. 前端

- Skills 页：个人/公共 Tab；管理员可导入公共；个人可导入；描述、脚本运行时、启停、删除。
- 游客只显示公共 Tab，无导入/管理入口。
- 聊天输入区 `SkillPicker`：分组多选，显示已选数量；新会话本地选择，已有会话即时 PUT。
- 工具调用沿用现有 ToolDrawer；文件/代码结果附带路径、exit code、截断提示。
- 切换会话时重新加载会话 Skill 选择。

## 11. 失败与降级

| 故障 | 行为 |
|---|---|
| Skill 快照读取失败 | 聊天降级为无 Skill，不阻断回答 |
| Skill 变更读取失败 | 降级为无尾注 |
| 沙箱未配置/Docker 不可用 | 工具返回“代码沙箱不可用”，不宿主降级 |
| 容器超时 | kill + force remove，返回超时结果 |
| 文件越权/symlink | 直接拒绝并返回安全错误 |
| 公共 Skill 被下架 | 下一次 chat reconcile 移除并写尾注 |
| 配额用尽 | 工具返回配额错误，不影响聊天 |

## 12. 当前限制

- 公共 Skill 仅管理员发布；管理员账号被攻破时影响面较大。
- 无在线编辑/版本回滚；同名重新导入返回 409，删除后重建。
- Python 只用标准库，Node 只用内置模块，不能 `npm install`/联网装依赖。
- 沙箱配额是进程内滑动窗口，重启后重置；生产可改为 DB/Redis 持久配额。
- 公共 Skill 目前无审核流；管理员发布即生效。
- `inbox_messages`、workspace 的长期归档策略还需完善。
- Docker 共享宿主内核，不能替代 gVisor/独立主机。

## 13. 代码地图

| 层 | 文件 |
|---|---|
| Skill 数据 | `backend/app/models/document.py`、`backend/app/models/skill.py`、`backend/app/models/chat.py` |
| 导入/目录 | `backend/app/services/skills/skill_import.py`、`skill_store.py` |
| 会话选择 | `backend/app/services/skills/conversation_skills.py`、`skill_changes.py` |
| API | `backend/app/api/integrations/skills.py`、`backend/app/api/chat/conversations.py` |
| Prompt/Runtime | `backend/app/agent/context/context.py`、`backend/app/agent/core/runtime.py` |
| 文件工具 | `backend/app/services/sandbox/`、`backend/app/agent/tools/filesystem_tool.py` |
| 沙箱 | `backend/app/sandbox_runner/`、`backend/app/agent/tools/sandbox_tool.py` |
| 迁移 | `backend/migrations/versions/d4e5f6a7b8c9_skill_layers_sandbox.py` |
| 前端 | `frontend/src/pages/Skills.tsx`、`components/skills/*`、`hooks/useConversationSkills.ts` |
| 部署 | `docker-compose.yml`、`.env.example`、`server.env.example` |
