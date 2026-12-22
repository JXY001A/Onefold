# Onefold 沙箱技术方案

> 版本：2026-12-20
> 状态：已实现（共享基础镜像 `onefold-sandbox:py312`；独立 `sandbox-runner`；一次性 Docker 子容器）
> 代码为准：`backend/app/sandbox_runner/`、`backend/app/services/sandbox/`、`sandbox/`、`deploy.sh`、`.github/workflows/deploy.yml`

## 1. 架构总览

### 1.1 定位与边界

沙箱用于在**不接触宿主、数据库、其他会话数据与公网**的前提下执行用户代码和 Skill 脚本，并把生成文件安全带回会话工作区。

覆盖范围：

- `run_code`：登录用户执行 Python / bash / Node 代码。
- `run_skill_script`：执行当前会话已选 Skill 的 `scripts/` 下脚本；游客只能运行公共 Skill 脚本。
- 一次性 Docker 子容器、资源限制、超时清理、输出截断、工作区文件与产物回传。
- 沙箱基础镜像构建、镜像分发、本地开发与生产部署。

不覆盖：

- Skill 的导入、权限、会话选择与 header 注入（见 `docs/skill-system-design.md`）。
- 图片 OCR / 视觉理解 / embedding：由宿主 `analyze_image`、`read_attachment`、RAG 索引链路承担。
- 对外 MCP 工具接入。

### 1.2 组件职责

```mermaid
flowchart TB
  subgraph Client["浏览器 / 前端"]
    UI["Chat 页面 / 文件预览 / 产物卡片"]
  end

  subgraph API["FastAPI app 容器（不挂 docker.sock）"]
    Chat["/api/chat + AgentRuntime"]
    Tool["agent/tools/sandbox_tool.py<br/>run_code / run_skill_script"]
    Quota["services/sandbox/quota.py<br/>每日执行次数"]
    WS["services/sandbox/workspace.py<br/>/workspace 与 /skills 虚拟文件系统"]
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
    SandboxImg["onefold-sandbox:py312<br/>Python 3.12 + Node.js 20 + 离线库"]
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

关键边界：

1. **API 进程不碰 Docker**：FastAPI 只通过内部 HTTP 调用 `sandbox-runner`；只有 runner 挂载 Docker socket。
2. **一次执行一个一次性容器**：不复用容器，不保留可被后续请求污染的文件系统状态；`finally` 强制删除。
3. **默认拒绝**：无网络、只读根文件系统、非 root、丢弃全部 capability、禁止提权、只挂载必要目录。
4. **宿主负责重能力**：OCR、视觉理解、embedding 不在沙箱内执行。
5. **失败可降级**：沙箱不可用、超时、配额用尽、脚本非法都以工具结果返回给模型，不阻断聊天主链路。

### 1.3 一次工具调用时序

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

### 1.4 容器内目录视图

```text
/workspace                     # 登录用户：bind mount data/workspaces/<conversation_id>，rw
├── .onefold/runs/run-*.*      # run_code 临时运行文件（执行后删除）
├── .onefold/output/*.log      # 输出超长时的完整日志（不计入工作区配额）
├── artifacts/                 # 约定产物目录，自动登记为可预览/下载文件
└── ...                        # 会话已有文件与脚本生成文件

/skills/<skill_id>/...         # 仅当前会话选中的 Skill，只读挂载
├── SKILL.md
├── scripts/                   # run_skill_script 只能执行 scripts/ 下脚本
└── resources/...

/tmp                           # tmpfs，noexec/nosuid/nodev，64MB（游客 /workspace 为 32MB tmpfs）
```

## 2. 执行模式与上层契约

### 2.1 `run_code`

- 仅登录用户可用；游客返回 `guest_code_denied`。
- 支持 `language`：`python` / `bash` / `node`；省略默认 `python`，兼容 `python3` / `py` / `sh` / `js` 等常见别名，以及模型把代码误写进 `language` 时的兜底恢复。
- 代码大小上限：100KB；不允许空代码。
- 三种语言统一使用 `sandbox_python_image`（默认 `onefold-sandbox:py312`）。
- 运行命令以参数列表传入，不拼接 shell 字符串：
  - Python：`python -I -B /workspace/.onefold/runs/run-*.py`
  - bash：`bash /workspace/.onefold/runs/run-*.sh`
  - Node：`node /workspace/.onefold/runs/run-*.js`
- 代码文件由 runner 写入 `/workspace/.onefold/runs/`，执行结束（含失败）后删除。
- 执行前后对用户工作区做快照对比：新增/修改文件生成 FileRef，最多 20 个。

### 2.2 `run_skill_script`

- `script` 必须是 `scripts/` 下的相对路径，后缀支持 `.py` / `.sh` / `.js` / `.mjs` / `.cjs`。
- Skill 必须在当前会话 `skill_ids` 中、可见且启用；游客只能运行公共 Skill。
- 参数 `args` 最多 20 个，作为独立参数列表传入，不经过 shell 拼接。
- app 与 runner 双重校验：拒绝绝对路径、`..`、非 `scripts/` 路径、非法 ID 和不支持的后缀。
- 运行命令：
  - `.py`：`python -I -B /skills/<id>/scripts/... <args>`
  - `.sh`：`bash /skills/<id>/scripts/... <args>`
  - `.js/.mjs/.cjs`：`node /skills/<id>/scripts/... <args>`

### 2.3 工具返回结构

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

- stdout / stderr 分别截断：登录用户 8192 字节，游客 4096 字节；任一超限标记 `truncated`。
- 登录用户完整输出写入 `/workspace/.onefold/output/<run_id>.log`（可写时）。
- 工作区 `artifacts/` 文件自动收集并注册（最多 20 个，单文件 ≤ 50MB，带 sha256 与 mime）。
- 工作区变化文件作为 FileRef 返回，最多 20 个。

### 2.4 模型与 Skill 能力提示

- 静态系统提示词 `GUARD_RULES`（`SYSTEM_PROMPT_VERSION = 27`，位于 `backend/app/agent/context/context.py` 与 `backend/app/agent/core/spec.py`）。
- `run_code` / `run_skill_script` 工具 description。
- 含脚本 Skill 的 header 追加“沙箱预装”说明（`skill_store.render_header_items`）。
- 明确告知模型：无网络，不能 `pip/npm install`；图片 OCR/视觉理解使用 `analyze_image` / `read_attachment`。

## 3. 隔离与安全约束

### 3.1 子容器参数

| 维度 | 当前配置 |
|---|---|
| 网络 | `network_mode = "none"` |
| 根文件系统 | `read_only = true` |
| IPC | `ipc_mode = "none"` |
| 能力 | `cap_drop = ["ALL"]` |
| 提权 | `security_opt = ["no-new-privileges"]`；可选 `SANDBOX_APPARMOR` 追加 `apparmor=docker-default` |
| 用户 | `10001:10001`（镜像内 `sandbox` 用户） |
| 工作目录 | `/workspace` |
| 环境变量 | 仅 `HOME=/tmp`、`PYTHONDONTWRITEBYTECODE=1`；不透传宿主环境与密钥 |
| 初始化 | `init = true` |
| 内存 | 登录 256MB，游客 128MB；`memswap_limit` 与内存相同（无额外 swap） |
| CPU | 0.5 核（`sandbox_cpus`） |
| 进程数 | `pids_limit = 64` |
| 文件描述符 | `nofile 128:128` |
| 单文件写入 | `fsize 16MB` |
| core dump | 0（禁用） |
| 超时 | 登录 20s，游客 10s；执行器硬上限 60s，超时 `kill` + `remove(force=True)` |
| 日志 | Docker JSON 日志轮转，单文件 1MB × 1 |
| 清理 | 每次执行 `finally` 强制删除容器与临时运行文件 |

### 3.2 挂载与路径边界

- **用户模式**：`data/workspaces/<conversation_id>` 读写挂载到 `/workspace`；路径必须是普通目录、非 symlink；执行前检查工作区大小（默认上限 256MB，`.onefold` 目录不计入）。
- **游客模式**：不挂载宿主工作区，`/workspace` 使用 32MB tmpfs，执行结束即销毁；不收集 artifacts、不做工作区快照。
- **Skill 目录**：仅挂载本次 payload 指定的 `skill_ids`；宿主目录必须存在且非 symlink；只读挂载到 `/skills/<skill_id>`。
- **虚拟文件系统**：app 侧 `workspace.py` 只允许 `/workspace/...` 与 `/skills/...`，路径必须为绝对虚拟路径，拒绝 `..`、`\`、NUL、symlink；`/skills` 只读；读写逐级使用 `O_NOFOLLOW`，防止符号链接逃逸。
- **宿主数据目录**：生产必须把 `SANDBOX_HOST_DATA_DIR` 配置为宿主机 `data` 绝对路径；runner 与 compose 用同一路径做 bind mount；`DATA_DIR` 也指向该目录以兼容只读根文件系统。

### 3.3 内部 HTTP 鉴权

- `sandbox-runner` 只监听内部端口 `8010`（compose `expose`，不发布公网端口）。
- `/run` 必须携带 `X-Sandbox-Token`，与 `SANDBOX_RUNNER_TOKEN` 使用常量时间比较；不匹配返回 401。
- 生产环境（`ENV=prod` 且配置了 runner URL）禁止 token 为空或以 `change-me` 开头。
- `/healthz` 同时检查进程与 Docker socket 可用性（`docker.from_env().ping()`），避免进程活着但无法创建子容器被误判健康。
- app 客户端使用 `httpx.AsyncClient(trust_env=False)` 直连 runner，绕过系统代理；本地 dev 默认回退 `http://127.0.0.1:8010` 与 `dev-sandbox`。

### 3.4 资源与配额

- **并发**：`SANDBOX_CONCURRENCY` 默认 1；超出并发进入信号量等待，等待超过 `SANDBOX_QUEUE_TIMEOUT_S`（默认 30s）返回 429。
- **每日执行次数**：按 `Asia/Shanghai` 自然日统计；登录用户 1000 次/日，游客 100 次/日；配置为 0 表示不限制；进程内计数（单副本假设）。
- **工作区配额**：单会话工作区超过 `SANDBOX_WORKSPACE_MB`（默认 256MB）拒绝执行。
- **工作区清理**：runner 每小时清理一次；最后修改时间超过 `SANDBOX_WORKSPACE_TTL_DAYS`（默认 30 天）的工作区删除。
- **产物限制**：单次最多收集 20 个 artifact；单文件超过 50MB 跳过。
- **队列超时与执行超时分层**：排队超时返回 429；执行超时返回 `timed_out=true` 并强制清理容器；客户端 HTTP 超时 = `max(30, timeout_s + 15)`。

## 4. 沙箱基础镜像

### 4.1 镜像构成

实现文件：`sandbox/Dockerfile`、`sandbox/requirements.txt`。

- 主体 `python:3.12-slim`，多阶段从 `node:20-slim` 复制 Node.js 20 运行时（node/npm/npx）。
- 安装 `poppler-utils` 与 `requirements.txt` 中的 Python 库。
- 创建 UID `10001` 的 `sandbox` 用户，工作目录 `/workspace`。
- `python` / `bash` / `node` 共用同一镜像，bash 内也可直接调用 `node`。

本地构建：

```bash
docker build -f sandbox/Dockerfile -t onefold-sandbox:py312 sandbox
```

当前本地构建体积约 565MB（随基础镜像和依赖更新变化）。

### 4.2 已安装能力

Python 依赖：

| 能力 | 依赖 |
|---|---|
| 数值计算 | `numpy>=1.26` |
| 表格分析 | `pandas>=2.2` |
| 图片处理 | `Pillow>=10`（不含 OCR） |
| PDF 读取 | `pypdf>=4.2`、`pdfplumber>=0.11` |
| Word / Excel / PPT | `python-docx>=1.1`、`openpyxl>=3.1`、`python-pptx>=1.0` |
| HTML / XML | `beautifulsoup4>=4.12`、`lxml>=5.0` |
| Markdown / 模板 | `markdown>=3.6`、`jinja2>=3.1` |
| 配置 / 文本表格 | `PyYAML>=6.0`、`tabulate>=0.9` |

系统工具：`poppler-utils`（`pdftotext` / `pdftoppm` 等）。

### 4.3 不放进沙箱的能力

| 能力 | 原因 | 替代方案 |
|---|---|---|
| RapidOCR / ONNX Runtime | 模型和依赖体积大、CPU/内存占用高，易超时或 OOM | 宿主 `analyze_image` / 附件解析 worker |
| OpenRouter 视觉模型 | 需要外网和 API Key；沙箱无网络 | 宿主 `analyze_image`、`read_attachment` |
| embedding / rerank | 由宿主/索引链路完成 | `index-worker` + RAG 配置 |
| OpenCV / OpenVINO / 大模型 | 体积与攻击面显著扩大 | 按需走宿主能力或专门镜像 |
| LibreOffice | 镜像过大、启动慢 | `python-docx` / `python-pptx` / `openpyxl` |

### 4.4 新增依赖准入标准

1. 高频、确定性的离线通用能力（文档/表格/图片基础处理）。
2. 对镜像体积、内存、启动时间的影响可控（需在 256MB/20s 限制下实测）。
3. 不引入网络、浏览器内核、GPU、大模型或系统服务依赖。
4. 能通过安全测试与真实 Skill 场景验证。

## 5. 配置项

全部配置定义在 `backend/app/config.py` 的 `Settings`，通过环境变量覆盖。

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `SANDBOX_RUNNER_URL` | 空 | 生产必填，如 `http://sandbox-runner:8010`；本地 dev 留空回退 `127.0.0.1:8010` |
| `SANDBOX_RUNNER_TOKEN` | 空 | app 与 runner 共享内部 token；本地 dev 回退 `dev-sandbox`；生产必须强随机 |
| `SANDBOX_HOST_DATA_DIR` | 空 | 宿主机 `data` 绝对路径，供 runner 交给 Docker 做 bind mount |
| `SANDBOX_PYTHON_IMAGE` | `onefold-sandbox:py312` | Python / bash / Node 共用子容器镜像 |
| `SANDBOX_CONCURRENCY` | `1` | runner 同时执行子容器数 |
| `SANDBOX_QUEUE_TIMEOUT_S` | `30` | runner 排队超时（秒） |
| `SANDBOX_TIMEOUT_S` | `20` | 登录用户单次执行超时（秒，执行器硬上限 60） |
| `SANDBOX_GUEST_TIMEOUT_S` | `10` | 游客单次执行超时（秒） |
| `SANDBOX_MEMORY_MB` | `256` | 登录用户内存上限（MB） |
| `SANDBOX_GUEST_MEMORY_MB` | `128` | 游客内存上限（MB） |
| `SANDBOX_CPUS` | `0.5` | 子容器 CPU 配额 |
| `SANDBOX_MAX_OUTPUT_BYTES` | `8192` | 登录用户 stdout/stderr 返回上限 |
| `SANDBOX_GUEST_MAX_OUTPUT_BYTES` | `4096` | 游客 stdout/stderr 返回上限 |
| `SANDBOX_MAX_RUNS_PER_DAY` | `1000` | 登录用户每日执行次数（自然日，0 为不限制） |
| `SANDBOX_GUEST_MAX_RUNS_PER_DAY` | `100` | 游客每日执行次数（自然日，0 为不限制） |
| `SANDBOX_WORKSPACE_MB` | `256` | 会话工作区大小上限（MB） |
| `SANDBOX_WORKSPACE_TTL_DAYS` | `30` | 工作区清理 TTL（天） |
| `SANDBOX_APPARMOR` | 空 | 非空时为子容器追加 `apparmor=docker-default` |

> compose 的 `sandbox-runner` 服务显式透传常用变量；未列出的配置使用 `config.py` 默认值或按需补充 compose 环境映射。

## 6. 构建、部署与本地开发

### 6.1 镜像构建与发布

`.github/workflows/deploy.yml` 的 `build` job 同时构建并推送两个镜像到 ACR：

| 镜像 | Dockerfile / 上下文 | 标签 |
|---|---|---|
| `onefold`（app / worker / runner 共用） | `./Dockerfile`，上下文 `.` | `<sha>`、`latest` |
| `onefold-sandbox`（沙箱子容器） | `./sandbox/Dockerfile`，上下文 `./sandbox` | `<sha>`、`latest` |

沙箱镜像使用独立 buildx 缓存作用域 `scope=sandbox`；关闭 provenance/sbom 以兼容 ACR 个人版。

### 6.2 部署解析与回滚

`deploy.sh` 启动流程：

1. 解析 `TAG` 与 `ONEFOLD_IMAGE`。
2. 解析 `SANDBOX_PYTHON_IMAGE`：优先显式环境变量；否则读 `.env`；兼容旧模板中将 `python:3.12-slim` 视为未覆盖并忽略；未覆盖时自动推导为 `${ONEFOLD_IMAGE}-sandbox:${TAG}`。
3. 拉取主镜像后单独拉取 `SANDBOX_PYTHON_IMAGE`；拉取失败时检查本地是否已有镜像，否则部署失败。
4. 回滚时若未显式覆盖，`SANDBOX_PYTHON_IMAGE` 随 `PREV` tag 切回上一版 sandbox 镜像。

### 6.3 生产与本地差异

- **生产 compose**：`app` 不挂 Docker socket；`sandbox-runner` 根文件系统只读、`/tmp` 为 32MB tmpfs、挂载 `./data` 与 `/var/run/docker.sock`、`cap_drop: ALL`、`no-new-privileges`、`mem_limit: 256m`，并通过 `group_add: DOCKER_GID` 访问 socket。
- **本地开发**：不经过 compose 时需要构建镜像并手动启动 runner：

```bash
docker build -f sandbox/Dockerfile -t onefold-sandbox:py312 sandbox

cd backend
SANDBOX_HOST_DATA_DIR="$(pwd)/data" \
SANDBOX_RUNNER_TOKEN=dev-sandbox \
python -m app.sandbox_runner
```

本地检查：

```bash
curl http://127.0.0.1:8010/healthz      # 期望 {"ok":true,"concurrency":1}
docker images onefold-sandbox:py312
docker run --rm --entrypoint sh onefold-sandbox:py312 -c 'python -V && node -v && bash --version | head -1'
```

### 6.4 升级或新增沙箱依赖

1. 修改 `sandbox/requirements.txt` 或 `sandbox/Dockerfile`。
2. 本地构建并在真实子容器内验证导入与基础操作。
3. 同步模型/Skill 能力提示（`GUARD_RULES`、工具 description、`skill_store.render_header_items`、`docs/skill-system-design.md`）。
4. 提交后 CI 推送同 commit sha 的 `onefold-sandbox:<sha>` 与 `latest`，部署脚本按同 tag 自动使用。
5. 若改动安全参数或工具语义，补充 `test_sandbox_runner.py` / `test_sandbox_tools.py` 回归。
6. 临时回退可通过 shell 环境变量传入 `SANDBOX_PYTHON_IMAGE`，或在服务器 `.env` 填写带仓库地址的镜像。

### 6.5 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| `沙箱不可用：All connection attempts failed` | runner 未启动，8010 无监听 | 启动 runner；检查端口占用 |
| 401 `invalid sandbox token` | app 与 runner token 不一致 | 本地统一 `dev-sandbox`；生产对齐强随机值 |
| 429 `代码沙箱排队超时` | 并发槽位占满 | 调大 `SANDBOX_CONCURRENCY` 或降低并发；检查长脚本超时 |
| runner 日志提示镜像不存在 | 本地未构建镜像或生产未拉到 ACR 镜像 | 本地构建；生产检查 `SANDBOX_PYTHON_IMAGE` 与 ACR 登录 |
| 本地请求被代理返回 502 | 系统代理拦截内网地址 | 客户端已 `trust_env=False`；检查旧版本覆盖 |
| 执行超时 | 超过 20s/10s 或资源超限 | 优化脚本/拆分任务或调整配置；容器仍会被强制删除 |
| `会话工作区已超过配额` | 工作区超过 `SANDBOX_WORKSPACE_MB`（默认 256MB） | 清理文件或调整配置；`.onefold` 不计入 |
| `Read-only file system: '/data'` | runner 根文件系统只读但 `DATA_DIR` 未挂载 | 确认 compose 对齐 `DATA_DIR` 与 `SANDBOX_HOST_DATA_DIR` 并重建 runner |
| 脚本被拒绝 `bad_script` | 不在 `scripts/`、后缀不支持或含 `..`/绝对路径 | 放到 `scripts/`，仅支持 `.py/.sh/.js/.mjs/.cjs` |
| 游客报 `guest_code_denied` | 游客不能执行通用 `run_code` | 使用 `run_skill_script` 运行公共 Skill 脚本 |
| 输出被截断 | 超过 8192/4096 字节上限 | 登录用户完整日志在 `.onefold/output/<run_id>.log`；重要结果写入文件或 `artifacts/` |

## 7. 验收、限制与演进

### 7.1 自动化测试

- `backend/tests/test_sandbox_runner.py`：安全 Docker 参数、游客 tmpfs 工作区、超时清理、镜像选择、Node 复用镜像、脚本路径校验。
- `backend/tests/test_sandbox_client.py`：内部客户端 `trust_env=False`。
- `backend/tests/test_sandbox_tools.py`：工具角色可见性、游客禁通用代码、`run_code` 转交 runner、产物登记、游客公共 Skill 脚本、能力提示文本。
- `backend/tests/test_sandbox_quota.py`：上海自然日配额、跨日重置、0 不限制。
- `backend/tests/test_tool_pipeline.py`：`run_code` / `run_skill_script` 在统一工具描述符与上下文快照中的覆盖。

真实环境验证（2026-12-15）：本地构建成功；子容器内完成预装库导入、`Pillow` 绘图、Office 文件生成、`pdftotext -v`、`node` 检查；runner `/healthz` 与 `run_code` 返回正常。

### 7.2 已知限制

1. **每日次数配额是进程内内存统计**：API 多副本或进程重启会重置/失效；当前假设单副本。
2. **工作区只检查总大小，不做磁盘硬配额**：依赖执行前 256MB 检查、容器 `fsize` 限制与 30 天 TTL 清理。
3. **子容器共享宿主内核**：强隔离依赖 Docker namespace/capability/seccomp/只读根等，非 microVM 级隔离。
4. **依赖固定在构建期**：子容器无网络，不能运行时 `pip/npm install`；`requirements.txt` 为 `>=` 下限，未锁定确定性 lockfile。
5. **Node.js 20 未预装额外 npm 包**：需要第三方包需在构建期补齐依赖镜像。
6. **缺少执行指标与告警**：当前依赖工具审计/日志，没有 OOM、超时、排队时延等指标。

### 7.3 后续升级路线

| 优先级 | 升级项 | 说明 |
|---|---|---|
| P1 | 沙箱镜像依赖锁定 | 固定 Python/系统依赖版本并记录镜像版本/commit |
| P1 | 按需补充轻量能力 | 根据真实 Skill 需求评估报告生成、日期处理、Node 常用库 |
| P1 | Skill 依赖声明 | 支持 Skill 声明所需能力或受控离线 wheelhouse，运行时仍禁止联网安装 |
| P2 | 更强隔离 | 公网/多租户场景评估 gVisor、Firecracker/microVM 或独立沙箱节点 |
| P2 | 配额与并发治理 | 每日配额落 Redis/DB 支持多副本；按用户/会话并发与总时长配额 |
| P2 | 可观测性 | 记录耗时、超时、OOM、exit code、排队时间、镜像版本并接入告警 |
| P3 | 多语言运行时 | 体积可控前提下增加 Ruby/Go/Rust 等独立镜像 |
| P3 | 工作区与产物治理 | 更细单文件/目录配额、产物上限配置化、TTL 清理提示 |

## 8. 代码地图

| 路径 | 作用 |
|---|---|
| `sandbox/Dockerfile`、`sandbox/requirements.txt` | 沙箱基础镜像与预装能力 |
| `backend/app/sandbox_runner/__main__.py` | 独立 runner 进程入口（端口 8010） |
| `backend/app/sandbox_runner/server.py` | `/run`、`/healthz`、token 校验、并发信号量、定时清理 |
| `backend/app/sandbox_runner/docker_exec.py` | 一次性 Docker 子容器创建、安全参数、超时与清理 |
| `backend/app/sandbox_runner/runtime_paths.py` | 宿主路径解析、Skill 挂载、产物收集、工作区清理 |
| `backend/app/services/sandbox/client.py` | app → runner 内部 HTTP 客户端 |
| `backend/app/services/sandbox/quota.py` | 每日执行次数（上海自然日） |
| `backend/app/services/sandbox/path_safety.py` | 逐级 `O_NOFOLLOW` 路径安全原语 |
| `backend/app/services/sandbox/workspace.py` | `/workspace` 与 `/skills` 虚拟文件系统、路径安全 |
| `backend/app/agent/tools/sandbox_tool.py` | `run_code` / `run_skill_script` 校验与结果适配 |
| `backend/app/agent/context/context.py`、`backend/app/services/skills/skill_store.py` | 沙箱能力提示（系统提示词 / Skill header） |
