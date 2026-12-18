# Onefold 沙箱技术方案

> 版本：2026-12-15
> 状态：已实现（`onefold-sandbox:py312` 基础镜像：bash / Python 3.12 / Node.js 20 + 独立 `sandbox-runner` + 一次性 Docker 子容器）
> 代码为准：实现细节以 `backend/app/sandbox_runner/`、`backend/app/services/sandbox/`、`sandbox/`、`deploy.sh` 与 `.github/workflows/deploy.yml` 为准。

## 1. 目标与范围

沙箱解决的核心问题：让用户代码和 Skill 脚本在不接触宿主、数据库、其他会话数据与公网的前提下执行，并可把生成的文件安全带回会话工作区。

覆盖范围：

- `run_code`：登录用户在隔离容器中执行 Python / bash / Node 代码。
- `run_skill_script`：执行当前会话已选 Skill 的 `scripts/` 下脚本；游客只能运行公共 Skill 脚本。
- 一次性 Docker 子容器、资源限制、超时清理、输出截断、工作区文件与产物回传。
- 沙箱基础镜像构建、镜像分发、本地开发与生产部署。
- 与宿主侧文档解析、图片 OCR/视觉理解等能力的边界划分。

不覆盖：

- Skill 的导入、权限、会话选择与 header 注入（见 `docs/skill-system-design.md`）。
- 图片 OCR / 视觉理解 / embedding（由宿主 `analyze_image`、`read_attachment`、RAG 索引链路承担）。
- 对外 MCP 工具接入。

## 2. 设计原则

1. **API 进程不碰 Docker**：FastAPI 只通过内部 HTTP 调用 `sandbox-runner`；只有 runner 挂载 Docker socket。
2. **一次执行一个一次性容器**：不复用容器，不保留可被后续请求污染的文件系统状态；`finally` 强制删除。
3. **默认拒绝**：无网络、只读根文件系统、非 root、丢弃全部 capability、禁止提权、只挂载当前会话必要目录。
4. **轻量基础镜像**：沙箱只预装常用离线文档/图片处理库；不把 OCR、OpenCV、大模型依赖塞进子容器，避免体积、内存、超时和攻击面扩大。
5. **宿主重能力负责重活**：图片识别、OCR、视觉理解、embedding 走宿主服务和工具；沙箱只做代码执行与文件生成。
6. **失败可降级**：沙箱不可用、超时、配额用尽、脚本非法都以工具结果返回给模型，不阻断聊天主链路。

## 3. 总体架构

### 3.1 组件与数据流

```mermaid
flowchart TB
  subgraph Client["浏览器 / 前端"]
    UI["Chat 页面 / 文件预览 / 产物卡片"]
  end

  subgraph API["FastAPI app 容器（不挂 docker.sock）"]
    Chat["/api/chat + AgentRuntime"]
    Tool["agent/tools/sandbox_tool.py<br/>run_code / run_skill_script"]
    Quota["services/sandbox/quota.py<br/>每日执行次数"]
    WS["services/sandbox/workspace.py<br/>/workspace 虚拟文件系统"]
    ClientSDK["services/sandbox/client.py<br/>内部 HTTP + X-Sandbox-Token<br/>trust_env=False"]
    OtherTools["analyze_image / read_attachment /<br/>read_file / write_file"]
  end

  subgraph Runner["sandbox-runner 容器"]
    Internal["sandbox_runner/server.py<br/>/run /healthz + 信号量排队"]
    Exec["sandbox_runner/docker_exec.py<br/>一次性子容器执行器"]
    Paths["sandbox_runner/runtime_paths.py<br/>skill 挂载 / 产物收集 / 清理"]
  end

  subgraph Host["宿主机资源"]
    Docker["Docker Engine<br/>/var/run/docker.sock"]
    Data["data/ 目录<br/>workspaces/ + skills/ + attachments/"]
    SandboxImg["onefold-sandbox:py312<br/>Python 3.12 + Node.js 20 + 通用离线库"]
    Vision["宿主侧 RapidOCR / OpenRouter 视觉模型"]
  end

  UI --> Chat
  Chat --> Tool
  Tool --> Quota
  Tool --> ClientSDK
  ClientSDK -->|"内部 HTTP :8010<br/>SANDBOX_RUNNER_TOKEN"| Internal
  Internal --> Exec
  Exec --> Paths
  Exec -->|"创建/启动/等待/删除"| Docker
  Docker --> SandboxImg
  Data -. "只读挂载 /skills/<id>" .-> Docker
  Data -. "读写挂载 /workspace" .-> Docker
  Tool --> WS
  Chat --> OtherTools
  OtherTools --> Vision
  UI -->|"文件预览/下载"| OtherTools
```

### 3.2 一次工具调用的时序

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant C as Chat API / AgentRuntime
  participant T as sandbox_tool
  participant Q as quota
  participant SC as sandbox client
  participant R as sandbox-runner
  participant D as Docker Engine
  participant S as 子容器
  participant FS as data/workspaces + data/skills

  U->>C: 提问（可能带 Skill 选择）
  C->>T: 模型发起 run_code / run_skill_script
  T->>T: 校验身份、语言/脚本路径、代码大小、Skill 可见性
  T->>Q: 检查每日执行次数
  T->>FS: 记录执行前工作区快照（登录用户）
  T->>SC: POST /run（payload）
  SC->>R: 内部 HTTP + X-Sandbox-Token（绕过系统代理）
  R->>R: 检查 token + 信号量排队
  R->>FS: 解析 workspace / skills 宿主路径
  R->>D: containers.create（安全参数 + 资源限制）
  D->>S: 启动一次性容器
  S->>FS: /workspace 可写（用户）或 tmpfs（游客）；只读 /skills
  S-->>D: 退出/超时
  D-->>R: logs + status
  R->>D: 强制 remove 容器
  R-->>SC: stdout/stderr/exit_code/duration/artifacts
  SC-->>T: JSON 结果
  T->>FS: 对比执行前后工作区文件，生成 FileRef
  T->>T: 注册 artifacts、截断输出、渲染工具结果
  T-->>C: 工具结果（模型继续回答/SSE 推前端）
```

### 3.3 容器内目录视图

```text
/workspace                     # 登录用户：bind mount data/workspaces/<conversation_id>，rw
├── .onefold/runs/run-*.py     # run_code 临时运行文件
├── .onefold/output/*.log      # 输出超长时的完整日志
├── artifacts/                 # 约定产物目录，自动登记为可预览/下载文件
└── ...                        # 会话已有文件与脚本生成文件

/skills/<skill_id>/...         # 仅当前会话选中的 Skill，只读挂载
├── SKILL.md
├── scripts/                   # run_skill_script 只能执行 scripts/ 下脚本
└── resources/...

/tmp                           # tmpfs，noexec/nosuid/nodev，64MB（游客 /workspace 为 32MB tmpfs）
```

## 4. 沙箱基础镜像

### 4.1 镜像构成

实现文件：

- `sandbox/Dockerfile`
- `sandbox/requirements.txt`

基础镜像以 `python:3.12-slim` 为主体，多阶段从 `node:20-slim` 复制 Node.js 20 运行时（含 npm/npx），构建时安装 `poppler-utils` 与 Python 依赖，创建 UID 为 10001 的 `sandbox` 用户，工作目录 `/workspace`。`python` / `bash` / `node` 共用同一镜像，bash 内也可直接调用 `node`。

本地构建命令：

```bash
docker build -f sandbox/Dockerfile -t onefold-sandbox:py312 sandbox
```

当前本地构建体积约 565MB（不同架构/基础镜像更新会有差异）。

### 4.2 已安装基础能力

#### Python 依赖

| 能力 | 依赖 | 典型用途 |
|---|---|---|
| 数值计算 | `numpy>=1.26` | 数组运算、统计计算、随机分布与评测指标 |
| 表格分析 | `pandas>=2.2` | 表格数据清洗、分组聚合、CSV/Excel 分析 |
| 图片处理 | `Pillow>=10` | 裁剪、缩放、格式转换、生成缩略图（不含 OCR） |
| PDF 读取 | `pypdf>=4.2`、`pdfplumber>=0.11` | 提取 PDF 文本/表格、拆分合并页面 |
| Word 文档 | `python-docx>=1.1` | 读取/生成 `.docx` |
| Excel 表格 | `openpyxl>=3.1` | 读取/生成 `.xlsx` |
| PPT 演示文稿 | `python-pptx>=1.0` | 读取/生成 `.pptx` |
| HTML 解析 | `beautifulsoup4>=4.12`、`lxml>=5.0` | 抓取/清洗离线 HTML，XML 解析 |
| Markdown | `markdown>=3.6` | Markdown 转 HTML |
| 模板渲染 | `jinja2>=3.1` | 生成报告、HTML、邮件模板 |
| 配置解析 | `PyYAML>=6.0` | YAML 读取/输出 |
| 表格文本 | `tabulate>=0.9` | 输出对齐的文本表格 |

#### 系统工具

| 工具 | 来源 | 用途 |
|---|---|---|
| `pdftotext` / `pdftoppm` 等 | `poppler-utils` | PDF 提取文本 / 页面转图片 |

真实容器内验证结果（2026-12-15）：

- 上述 Python 库全部可导入；
- 可在 `/workspace` 内生成 `.png` / `.docx` / `.xlsx` / `.pptx`；
- `pdftotext -v` 可执行，返回 `pdftotext version 25.03.0`。

### 4.3 明确不放进沙箱的能力

| 能力 | 原因 | 替代方案 |
|---|---|---|
| RapidOCR / ONNX Runtime | 模型和依赖体积大，CPU/内存占用高，20s/256MB 限制下容易超时或 OOM | 宿主 `analyze_image` / 附件解析 worker |
| OpenRouter 视觉模型 | 需要外网和 API Key；沙箱 `--network none` | 宿主 `analyze_image`、`read_attachment` |
| embedding / rerank | 需要在先宿主/索引链路完成，不适合无网沙箱 | `index-worker` + RAG 配置 |
| OpenCV / OpenVINO / 大模型 | 体积与攻击面显著扩大，超出轻量通用能力范围 | 按需走宿主能力或专门镜像 |
| LibreOffice | 镜像过大，启动慢 | 优先使用 `python-docx` / `python-pptx` / `openpyxl` |

### 4.4 模型与 Skill 能力提示

为让模型知道沙箱能做什么，当前在以下位置写入预装能力摘要：

- 静态系统提示词 `GUARD_RULES`（`SYSTEM_PROMPT_VERSION = 13`）；
- `run_code` / `run_skill_script` 的工具 schema description；
- 含脚本 Skill 的 header（`skill_store.render_header_items` 追加“沙箱预装”一行）；
- 说明“无网络，不能 pip/npm install；图片 OCR/视觉理解使用 `analyze_image`/`read_attachment`”。

## 5. 执行模式

### 5.1 `run_code`

- 仅登录用户可用；游客被拒绝（`guest_code_denied`）。
- 支持 `language`：`python` / `bash` / `node`。
- 代码大小上限：100KB。
- Python / bash / Node 统一使用 `sandbox_python_image`（默认 `onefold-sandbox:py312`，镜像同时内置 bash、Python 3.12 与 Node.js 20）。
- 代码由 runner 写入 `/workspace/.onefold/runs/run-<uuid>.py|sh|js`，命令以参数列表方式启动，不拼接 shell 字符串。
- 执行前/后对用户工作区做文件快照，新增/修改文件转成 FileRef 随工具结果返回，最多 20 个。

### 5.2 `run_skill_script`

- `script` 必须是 `scripts/` 下的相对路径，后缀支持 `.py` / `.sh` / `.js` / `.mjs` / `.cjs`。
- Skill 必须在当前会话 `skill_ids` 中、可见且启用；游客只能运行公共 Skill。
- 参数 `args` 最多 20 个，按参数列表传给脚本。
- 脚本路径和 Skill 目录由 runner 二次校验，拒绝绝对路径、`..`、symlink 与非法 ID。
- 执行模式与 `run_code` 相同，只是子容器命令为 `python|bash|node /skills/<id>/scripts/... <args>`。

### 5.3 返回结构

工具返回并落审计的结构化结果包括：

```json
{
  "ok": true,
  "exit_code": 0,
  "stdout": "...",
  "stderr": "...",
  "truncated": false,
  "timed_out": false,
  "duration_ms": 1234,
  "artifacts": [],
  "files": [],
  "display": {"label": "执行代码", "kind": "code", "target": "python 代码"}
}
```

- 输出超过上限时截断：登录用户 8192 字节，游客 4096 字节。
- 登录用户完整输出写入 `/workspace/.onefold/output/<run_id>.log`（若可写）。
- 工作区 `artifacts/` 下文件自动收集（最多 20 个，单文件 ≤ 50MB）并注册为 artifact，供前端预览/下载。
- 工作区变化文件作为统一 `FileRef` 返回，最多 20 个。

## 6. 隔离与安全参数

### 6.1 子容器参数

| 维度 | 当前配置 |
|---|---|
| 网络 | `network_mode = "none"` |
| 根文件系统 | `read_only = true` |
| IPC | `ipc_mode = "none"` |
| 能力 | `cap_drop = ["ALL"]` |
| 提权 | `security_opt = ["no-new-privileges"]`；可选 `SANDBOX_APPARMOR` 追加 `apparmor=docker-default` |
| 用户 | `10001:10001`（镜像内 `sandbox` 用户） |
| 工作目录 | `/workspace` |
| 环境变量（子容器） | 仅 `HOME=/tmp`、`PYTHONDONTWRITEBYTECODE=1`；不透传宿主环境与密钥 |
| 初始化 | `init = true` |
| 内存 | 登录用户 256MB，游客 128MB；`memswap_limit` 与内存相同（无额外 swap） |
| CPU | 0.5 核（`sandbox_cpus`） |
| 进程数 | `pids_limit = 64` |
| 文件描述符 | `nofile 128:128` |
| 单文件写入 | `fsize 16MB` |
| core dump | 0（禁用） |
| 超时 | 登录 20s，游客 10s；执行器上限 60s，容器超时被 kill |
| 日志 | Docker JSON 日志轮转，单文件 1MB × 1 |
| 清理 | 每次执行 `finally` 强制 `docker rm -f` |

### 6.2 挂载边界

- **用户模式**：`data/workspaces/<conversation_id>` 挂载到 `/workspace`，读写；检查路径非 symlink、工作区总大小 ≤ `SANDBOX_WORKSPACE_MB`（默认 50MB）。
- **游客模式**：不挂载宿主工作区，`/workspace` 使用 32MB tmpfs，执行结束即销毁。
- **Skill 目录**：仅挂载本次 payload 指定的 `skill_ids`；宿主目录必须存在、非 symlink；只读挂载到 `/skills/<skill_id>`。
- **宿主数据目录**：生产必须配置 `SANDBOX_HOST_DATA_DIR` 为宿主机绝对路径（runner 与 compose 都使用同一路径做 bind mount）。

### 6.3 内部 HTTP 鉴权

- `sandbox-runner` 只暴露内部端口 `8010`，不发布公网端口；compose 中 `expose: ["8010"]`。
- 请求必须携带 `X-Sandbox-Token`，与 `SANDBOX_RUNNER_TOKEN` 常量时间比较；不匹配返回 401。
- 生产环境 `ENV=prod` 且启用 runner 时，配置校验器禁止空 token 或 `change-me*` 默认值。
- app 侧 `sandbox/client.py` 使用 `httpx.AsyncClient(trust_env=False)` 直连 runner，避免本地 HTTP 请求被系统代理劫持导致 502。
- 本地开发模式（`ENV=dev` 且未配置 URL）默认回退 `http://127.0.0.1:8010` 和 `dev-sandbox` token。

### 6.4 资源与配额

- **每日执行次数**：按 `Asia/Shanghai` 自然日统计，登录用户 1000 次/日，游客 100 次/日；配置为 `0` 时不限制。由 API 进程内计数（单副本假设）。
- **runner 并发**：`SANDBOX_CONCURRENCY` 默认 1，超出并发进入信号量等待；排队超过 `SANDBOX_QUEUE_TIMEOUT_S`（默认 30s）返回 429。
- **工作区配额**：单会话工作区超过 50MB 拒绝执行；30 天未修改工作区由 runner 每小时清理任务删除（`SANDBOX_WORKSPACE_TTL_DAYS`）。
- **产物限制**：单次最多收集 20 个 artifact，单文件超过 50MB 跳过。

## 7. 配置项

全部配置定义在 `backend/app/config.py` 的 `Settings`，通过环境变量覆盖。

### 7.1 沙箱核心配置

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `SANDBOX_RUNNER_URL` | 空 | 生产必填，例如 `http://sandbox-runner:8010`；本地 dev 留空自动回退 `127.0.0.1:8010` |
| `SANDBOX_RUNNER_TOKEN` | 空 | app 与 runner 共享内部 token；本地 dev 回退 `dev-sandbox`；生产必须强随机 |
| `SANDBOX_HOST_DATA_DIR` | 空 | 宿主机 `data` 绝对路径，供 runner 交给 Docker 做 bind mount |
| `SANDBOX_PYTHON_IMAGE` | `onefold-sandbox:py312` | Python / bash / Node 共用子容器镜像 |
| `SANDBOX_CONCURRENCY` | `1` | runner 同时执行子容器数 |
| `SANDBOX_QUEUE_TIMEOUT_S` | `30` | runner 排队超时（秒） |
| `SANDBOX_TIMEOUT_S` | `20` | 登录用户单次执行超时（秒，执行器最大 60） |
| `SANDBOX_GUEST_TIMEOUT_S` | `10` | 游客单次执行超时（秒） |
| `SANDBOX_MEMORY_MB` | `256` | 登录用户内存上限（MB） |
| `SANDBOX_GUEST_MEMORY_MB` | `128` | 游客内存上限（MB） |
| `SANDBOX_CPUS` | `0.5` | 子容器 CPU 配额 |
| `SANDBOX_MAX_OUTPUT_BYTES` | `8192` | 登录用户 stdout/stderr 返回上限 |
| `SANDBOX_GUEST_MAX_OUTPUT_BYTES` | `4096` | 游客 stdout/stderr 返回上限 |
| `SANDBOX_MAX_RUNS_PER_DAY` | `1000` | 登录用户每日执行次数（自然日，0 为不限制） |
| `SANDBOX_GUEST_MAX_RUNS_PER_DAY` | `100` | 游客每日执行次数（自然日，0 为不限制） |
| `SANDBOX_WORKSPACE_MB` | `50` | 会话工作区大小上限（MB） |
| `SANDBOX_WORKSPACE_TTL_DAYS` | `30` | 工作区清理 TTL（天） |
| `SANDBOX_APPARMOR` | 空 | 非空时为子容器追加 `apparmor=docker-default` |

> 说明：当前 `docker-compose.yml` 的 `sandbox-runner` 服务显式透传了常用变量；未列出的配置可使用 `config.py` 默认值，或按需补充 compose 环境映射。

### 7.2 生产与本地差异

- 生产 compose：`app` 容器不挂 Docker socket；`sandbox-runner` 以只读根文件系统 + tmpfs `/tmp` 运行，挂载 `./data` 与 `/var/run/docker.sock`，`cap_drop: ALL`，`no-new-privileges: true`，`mem_limit: 256m`。
- 本地开发：不经过 compose 时，需要手动启动 runner 并构建沙箱镜像：

```bash
docker build -f sandbox/Dockerfile -t onefold-sandbox:py312 sandbox

cd backend
SANDBOX_HOST_DATA_DIR="$(pwd)/data" \
SANDBOX_RUNNER_TOKEN=dev-sandbox \
python -m app.sandbox_runner
```

## 8. 镜像构建、发布与回滚

### 8.1 CI 构建

`.github/workflows/deploy.yml` 的 `build` job 会同时构建并推送两个镜像到 ACR：

| 镜像 | Dockerfile / 上下文 | 标签 |
|---|---|---|
| `onefold`（app / worker / runner 共用） | `./Dockerfile`，上下文 `.` | `<sha>`、`latest` |
| `onefold-sandbox`（沙箱子容器） | `./sandbox/Dockerfile`，上下文 `./sandbox` | `<sha>`、`latest` |

沙箱镜像使用独立 buildx 缓存作用域 `scope=sandbox`；推送关闭 provenance/sbom，兼容 ACR 个人版。

### 8.2 部署解析

`deploy.sh` 启动流程：

1. 解析 `TAG` 与 `ONEFOLD_IMAGE`。
2. 解析 `SANDBOX_PYTHON_IMAGE`：
   - 优先使用显式环境变量覆盖；
   - 否则读 `.env` 中的 `SANDBOX_PYTHON_IMAGE`；
   - 兼容旧模板：`.env` 残留的 `python:3.12-slim` 视为未覆盖并提示忽略；
   - 未覆盖时自动推导为 `${ONEFOLD_IMAGE}-sandbox:${TAG}`（与 CI 推送路径一致）。
3. `docker compose pull` 后单独 `docker pull "$SANDBOX_PYTHON_IMAGE"`，拉取失败时检查本地是否已有该镜像，否则部署失败（避免新版本 app 起来但子容器镜像缺失）。
4. 迁移/启动/探活失败回滚时，若未显式覆盖，`SANDBOX_PYTHON_IMAGE` 会随 `PREV` tag 切回上一版 sandbox 镜像。

### 8.3 升级或新增沙箱依赖

升级清单：

1. 修改 `sandbox/requirements.txt` 或 `sandbox/Dockerfile`（新增系统包）。
2. 本地构建并验证：`docker build -f sandbox/Dockerfile -t onefold-sandbox:py312 sandbox`，在真实子容器内验证导入与基础操作。
3. 更新模型/Skill 能力提示（`GUARD_RULES`、`run_code`/`run_skill_script` description、`skill_store.render_header_items`、`docs/skill-system-design.md`）。
4. 提交后 CI 会推送同 commit sha 的 `onefold-sandbox:<sha>` 与 `latest`，部署脚本按同 tag 自动使用。
5. 若改动了安全参数或工具语义，补充 `backend/tests/test_sandbox_runner.py` / `test_sandbox_tools.py` 回归测试。
6. 若需要临时回退到旧镜像，可通过 shell 环境变量显式传入 `SANDBOX_PYTHON_IMAGE`，或在服务器 `.env` 填写带仓库地址的镜像；`.env` 中残留的本地 tag（如 `onefold-sandbox:py312` / `python:3.12-slim`）会被忽略并自动使用 ACR 同 tag 的 sandbox 镜像。

## 9. 本地开发与排障

### 9.1 本地检查

```bash
curl http://127.0.0.1:8010/healthz      # 期望 {"ok":true,"concurrency":1}
docker images onefold-sandbox:py312     # 确认基础镜像存在
docker run --rm --entrypoint sh onefold-sandbox:py312 -c 'python -V && node -v && bash --version | head -1'
```

### 9.2 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `run_code` 返回“沙箱不可用：All connection attempts failed” | `sandbox-runner` 未启动，8010 无监听 | 按 7.2 启动 runner；确认端口未被占用 |
| 返回 401 `invalid sandbox token` | app 与 runner 的 `SANDBOX_RUNNER_TOKEN` 不一致 | 本地都用 `dev-sandbox`；生产对齐同一个强随机值 |
| 返回 429 `代码沙箱排队超时` | 并发槽位被占满 | 调大 `SANDBOX_CONCURRENCY` 或降低并发请求；检查长脚本超时 |
| `代码沙箱不可用：...` 且 runner 日志提示镜像不存在 | 本地未构建 `onefold-sandbox:py312` 或生产未拉到 ACR 镜像 | 本地执行构建命令；生产检查 `SANDBOX_PYTHON_IMAGE` 与 ACR 登录 |
| 本地请求被代理返回 502 | 系统 HTTP 代理拦截 `127.0.0.1:8010` | 客户端已使用 `trust_env=False`；若仍异常检查代码是否被旧版本覆盖 |
| 执行超时 | 脚本耗时超过 20s/10s，或资源超限 | 优化脚本、拆分任务，或调整配置；超时容器仍会被强制删除 |
| `会话工作区已超过配额` | 当前会话 `/workspace` 超过 50MB | 清理工作区文件或生成产物；必要时调整 `SANDBOX_WORKSPACE_MB` |
| runner 启动即退出，日志 `Read-only file system: '/data'` | `sandbox-runner` 根文件系统只读，但 `DATA_DIR` 指向未挂载的 `/data` | compose 已将 `DATA_DIR` 对齐为 `SANDBOX_HOST_DATA_DIR` 并挂载数据目录；重建 `sandbox-runner` |
| 脚本被拒绝 `bad_script` | 不在 `scripts/` 下、后缀不在支持列表或含 `..`/绝对路径 | 将脚本放到 Skill 的 `scripts/`，只支持 `.py/.sh/.js/.mjs/.cjs` |
| 游客报 `guest_code_denied` | 游客不能执行通用 `run_code` | 使用 `run_skill_script` 运行选中的公共 Skill 脚本 |
| 输出显示被截断 | 超过 8192/4096 字节上限 | 登录用户完整输出在 `/workspace/.onefold/output/<run_id>.log`；重要结果写入文件或 `artifacts/` |

## 10. 验收与测试

当前自动化测试覆盖：

- `backend/tests/test_sandbox_runner.py`：安全 Docker 参数（network none / read-only / cap drop / no-new-privileges / user 10001 / working_dir）、游客 tmpfs 工作区、超时仍清理容器、镜像选择。
- `backend/tests/test_sandbox_client.py`：内部客户端必须 `trust_env=False` 绕过系统代理。
- `backend/tests/test_sandbox_tools.py`：工具角色可见性、游客禁通用代码、`run_code` 转交 runner、产物登记、游客公共 Skill 脚本、默认沙箱镜像与能力提示文本。
- `backend/tests/test_tool_pipeline.py`：`run_code`/`run_skill_script` 在统一工具描述符与上下文快照中的覆盖。

真实环境验证（2026-12-15）：

- 本地构建 `onefold-sandbox:py312` 成功；
- 子容器内完成 `numpy`/`pandas` 导入、`Pillow` 绘图、`python-docx`/`openpyxl`/`python-pptx` 文件生成、全部预装库导入、`pdftotext -v` 与 `node -v` / `node --check` 检查；
- `sandbox-runner` `/healthz` 返回正常，`run_code` 返回 `exit 0`。

## 11. 已知限制

1. **每日次数配额是进程内内存统计**：API 多副本或进程重启会重置/失效；当前部署假设单副本（与全局信号量一致）。
2. **工作区只检查总大小，不做磁盘硬配额**：依赖 50MB 执行前检查和 30 天 TTL 清理；bind mount 下无法严格限制单个容器写入磁盘总量（容器有 fsize 限制）。
3. **子容器共享宿主内核**：强隔离依赖 Docker 的 namespace/capability/seccomp/只读根等；并非 microVM 级隔离。
4. **沙箱依赖升级需要在构建镜像时进行**：子容器无网络，不能在运行时 `pip install` 或 `npm install`；依赖版本在构建时解析，尚无镜像 digest 锁定。
5. **Node.js 20 已内置同一沙箱镜像**：未预装额外 npm 包，且无网络不能 `npm install`；Node Skill 脚本若需要第三方包需后续补齐依赖镜像。
6. **PyPI/apt 包版本为下限约束**：`requirements.txt` 目前使用 `>=`，未锁定确定性 lockfile；不同时间构建可能拿到更新的小版本。
7. **没有沙箱执行指标与告警**：当前通过工具审计/日志排查，缺少 OOM/超时/排队时延等指标。

## 12. 后续升级路线

按优先级建议：

| 优先级 | 升级项 | 说明 |
|---|---|---|
| P1 | 沙箱镜像依赖锁定 | 生成 `requirements.lock` 或 `uv pip compile` 固定版本，并记录镜像版本/commit，保证可复现 |
| P1 | 更多轻量能力按需评估 | 根据真实 Skill 需求考虑 `reportlab`（PDF 生成）、`python-dateutil`、`requests`（无网络时价值有限）、Node 常用库；仍坚持“轻量、按需、不改安全边界” |
| P1 | Skill 依赖声明 | 支持 Skill 包内声明所需通用能力/版本，或提供受控离线 wheelhouse；运行时仍禁止联网安装 |
| P2 | 更强隔离 | 对公网/多租户场景评估 gVisor、Firecracker/microVM 或独立沙箱节点；当前 Docker 隔离适合受控管理员/个人脚本阶段 |
| P2 | 配额与并发治理增强 | 每日配额落 Redis/DB 以支持多副本；按用户/会话的并发与总时长配额；避免内存字典单副本假设 |
| P2 | 运行时可观测性 | 记录每次执行耗时、超时、OOM、exit code、排队时间、镜像版本；接入监控/告警 |
| P2 | 沙箱镜像版本管理 | 以 `onefold-sandbox:<sha>` 固定每次发布版本，配置 `latest` 仅做参考；支持灰度与快速回滚验证 |
| P3 | 多语言运行时 | 在体积可控前提下增加 Ruby/Go/Rust 等镜像与 `SCRIPT_META` 映射；按需拆分独立镜像，避免单个镜像膨胀 |
| P3 | 工作区与产物治理 | 更细的单文件/目录配额、产物大小上限配置化、按 TTL/占用自动清理与用户可见提示 |
| P3 | 重能力宿主化继续收敛 | OCR/视觉/embedding 统一留在宿主服务；沙箱只沉淀轻量确定性处理能力，避免把模型依赖下沉 |

### 新增依赖的准入标准

1. 是否是高频、确定性的离线通用能力（如文档/表格/图片基础处理）。
2. 对镜像体积、内存、启动时间的影响是否可控（需在 256MB/20s 限制下实测）。
3. 是否引入网络、浏览器内核、GPU、大模型或系统服务依赖（默认拒绝）。
4. 是否能通过安全测试与真实 Skill 场景验证。

## 13. 代码地图

| 路径 | 作用 |
|---|---|
| `sandbox/Dockerfile`、`sandbox/requirements.txt` | 沙箱 Python 基础镜像与预装能力清单 |
| `backend/app/sandbox_runner/__main__.py` | 独立 runner 进程入口（端口 8010） |
| `backend/app/sandbox_runner/server.py` | 内部 HTTP `/run`、`/healthz`、token 校验、并发信号量 |
| `backend/app/sandbox_runner/docker_exec.py` | 一次性 Docker 子容器创建、安全参数、超时与清理 |
| `backend/app/sandbox_runner/runtime_paths.py` | 宿主路径解析、Skill 只读挂载、产物收集、工作区清理 |
| `backend/app/services/sandbox/client.py` | app → runner 内部 HTTP 客户端（绕过代理） |
| `backend/app/services/sandbox/quota.py` | 每日执行次数（自然日计数） |
| `backend/app/services/sandbox/workspace.py` | `/workspace` 与 `/skills` 虚拟文件系统、路径安全 |
| `backend/app/agent/tools/sandbox_tool.py` | 模型工具 `run_code` / `run_skill_script` 校验与结果适配 |
| `backend/app/agent/context/context.py`、`backend/app/services/skills/skill_store.py` | 沙箱能力提示（系统提示词 / Skill header） |
| `docker-compose.yml`、`deploy.sh`、`.github/workflows/deploy.yml` | runner 编排、沙箱镜像构建分发与回滚 |
