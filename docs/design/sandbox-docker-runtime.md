# 沙箱与 Docker 运行时技术梳理（审查稿）

> 整理日期：2026-12-22  
> 用途：梳理 Onefold 沙箱与 Docker、sandbox-runner、镜像、容器、文件存储、Artifacts 和模型返回链路的当前实现，供审查定稿。  
> 说明：以当前代码为准；标注“当前缺口/待决策”的部分是评审点，不代表已实现。

---

## 1. 总体结论

Onefold 的代码执行链路可以概括为：

```text
模型请求工具
  → app 进程里的 sandbox_tool 做参数、权限、配额校验
  → 通过内部 HTTP 调用常驻服务 sandbox-runner
  → sandbox-runner 通过宿主机 Docker API（docker.sock）创建一次性子容器
  → 子容器使用 onefold-sandbox 镜像执行 Python / bash / Node 代码
  → 结束或超时后销毁容器
  → app 做工作区快照对比、生成 FileRef、登记 artifacts
  → 文本结果回给模型；结构化文件信息经 SSE 返回前端
```

关键边界：

1. **`sandbox-runner` 是控制面**：常驻服务容器，负责调度和调用 Docker，不执行用户代码。
2. **`onefold-sbx-*` 是数据面**：一次性 Docker 子容器，真正执行不可信用户代码。
3. **app 不接触 Docker socket**：只有 `sandbox-runner` 挂载 `/var/run/docker.sock`。
4. **Docker 是当前唯一的代码执行隔离底层**：没有本地进程 fallback，也没有 microVM/gVisor。
5. **模型只收到工具文本结果**；文件预览/下载的 FileRef 主要走前端 SSE 通道，不会自动注入模型上下文。

---

## 2. 容器与镜像总览

### 2.1 Compose 服务与容器

`docker-compose.yml` 中每个 service 是独立容器（部分共享同一镜像）：

| Service | 是否独立容器 | 使用镜像 | 说明 |
|---|---|---|---|
| `app` | 是 | `onefold:<tag>` | FastAPI 主服务 |
| `memory-worker` | 是 | `onefold:<tag>` | 长期记忆提取 |
| `index-worker` | 是 | `onefold:<tag>` | 文档解析 / embedding / 索引 |
| `attachment-worker` | 是 | `onefold:<tag>` | 附件解析 |
| `sandbox-runner` | 是 | `onefold:<tag>` | 沙箱调度服务，启动命令 `python -m app.sandbox_runner` |
| `db` | 是 | `pgvector/pgvector:pg16` | PostgreSQL + pgvector |
| `caddy` | 是 | `caddy:2` | 反向代理 / HTTPS |
| `beszel` | 条件启动 | `henrygd/beszel` | 监控面板，`profiles: ["obs"]` |
| `beszel-agent` | 条件启动 | `henrygd/beszel-agent` | 监控 agent，`profiles: ["obs"]` |
| `onefold-sbx-*` | 动态创建 | `onefold-sandbox:<tag>` | runner 为每次代码执行创建的一次性子容器，不在 compose 中 |

要点：

- `app` 与各 worker / `sandbox-runner` 共用同一个 `onefold` 业务镜像，仅启动命令不同；
- `onefold-sandbox` 是第二套自建镜像，只给代码执行子容器使用；
- 沙箱子容器和 runner 是宿主机上的**兄弟容器**，不是嵌套容器。

### 2.2 两套自建镜像

| 镜像 | 构建文件 | 运行时用途 |
|---|---|---|
| `onefold` | 根目录 `Dockerfile` | app、三个 worker、sandbox-runner |
| `onefold-sandbox` | `sandbox/Dockerfile` | 代码执行子容器 |

CI（`.github/workflows/deploy.yml`）会分别构建并推送两套镜像到 ACR：

```text
<registry>/<namespace>/onefold:<sha>
<registry>/<namespace>/onefold-sandbox:<sha>
```

### 2.3 镜像构建、分发、使用流程

```mermaid
flowchart TD
  A["push main / workflow_dispatch"] --> B["GitHub Actions deploy.yml build job"]
  B --> B1["构建 onefold:<sha> 并推送 ACR"]
  B --> B2["构建 onefold-sandbox:<sha> 并推送 ACR"]
  B2 --> C["deploy job scp compose/Caddyfile/deploy.sh + ssh 执行 deploy.sh"]
  C --> D["服务器解析 ONEFOLD_IMAGE / SANDBOX_PYTHON_IMAGE"]
  D --> E["docker compose pull / docker pull SANDBOX_PYTHON_IMAGE"]
  E --> F["镜像进入宿主机 Docker Daemon 本地镜像库"]
  F --> G["docker compose up -d 启动 app/workers/sandbox-runner/db/caddy"]
  G --> H["sandbox-runner 读取 SANDBOX_PYTHON_IMAGE 环境变量"]
  H --> I["代码执行时 runner 通过 docker.sock 把镜像名发给宿主机 dockerd"]
  I --> J["dockerd 用本地 onefold-sandbox 镜像层创建一次性子容器"]
```

- `SANDBOX_PYTHON_IMAGE` 默认解析为 `${ONEFOLD_IMAGE}-sandbox:${TAG}`（可覆盖）；
- 部署脚本在启动前单独 `docker pull` 沙箱镜像，失败且本地不存在则中止部署；
- 沙箱镜像落在**宿主机 Docker 镜像库**，不是拉进 runner 容器内部；
- `sandbox-runner` 只把镜像名传给 Docker API，子容器文件系统由宿主机 dockerd 基于镜像层创建。

---

## 3. Docker 容器与系统进程基础

### 3.1 容器本质

Docker 容器不是虚拟机，也不是另一类进程；它本质上是**宿主机内核上的进程组**，加上 namespace / cgroup / 镜像根文件系统 / capabilities 等隔离。

```text
宿主机普通进程
  ├── 共享宿主根文件系统、网络、PID 空间、用户权限、环境变量
  └── 无资源上限

Docker 容器进程
  ├── 同一宿主机内核
  ├── 独立根文件系统（镜像层 + 挂载）
  ├── 独立 PID / Network / IPC / Mount / UTS namespace
  ├── cgroup 资源限制
  └── 按配置降权（非 root、cap_drop、no-new-privileges）
```

| 维度 | 宿主普通进程 | Docker 容器 |
|---|---|---|
| 内核 | 宿主内核 | 共用宿主内核 |
| 文件系统 | 宿主根文件系统 | 镜像提供的根文件系统，可只读+挂载 |
| 网络 | 宿主网络 | 独立 network namespace；沙箱为 `none` |
| PID | 宿主 PID 空间 | 容器内独立 PID namespace，从 1 开始 |
| 用户 | 启动用户 | 指定容器用户，如 `10001:10001` |
| 资源限制 | 手动配置 | cgroup：内存、CPU、pids 等 |
| 权限 | 继承启动权限 | 可 drop capabilities、禁止提权 |
| 生命周期 | 手动管理 | 随容器主进程结束，Docker 清理整个容器 cgroup |
| 环境变量 | 继承宿主 | 仅显式传入 |

### 3.2 PID namespace 与 PID 1

同一个进程在宿主机和容器内看到的 PID 不同：

```text
宿主机视角：PID 18888  python /workspace/.onefold/runs/run-abc.py
容器内视角：PID 1      python /workspace/.onefold/runs/run-abc.py
```

- 宿主机 PID：全局唯一，用于内核调度、信号和系统查看；
- 容器内 PID：独立 namespace 中的相对编号；
- 容器 ID：Docker 管理的标识，用于 create/start/logs/remove，不是内核 PID。

PID 1 的特殊性：

1. 默认不响应普通信号，除非显式注册处理；
2. 负责回收孤儿进程，避免僵尸进程；
3. 进程退出通常意味着容器主进程结束；
4. 业务进程不处理子进程回收时，需要容器 init。

我们的子容器设置 `init: true`，实际结构类似：

```text
容器内 PID namespace
├── PID 1 tini / docker-init
│   └── PID 7 python /workspace/.onefold/runs/run-xxx.py
```

目的：正确转发信号、回收用户代码 fork 出的子进程，避免僵尸进程影响容器退出。

### 3.3 容器与普通进程的作用差异

容器给沙箱带来四个关键能力：

1. **环境一致**：Python/Node/依赖固定在 `onefold-sandbox` 镜像中；
2. **隔离**：用户代码不能直接看到宿主文件、网络、环境变量、其他会话；
3. **资源限制**：内存、CPU、pids、文件大小、超时；
4. **生命周期**：每次执行一个一次性容器，结束/超时直接销毁，不留可复用状态。

---

## 4. Docker Daemon、`docker.sock` 与 Runner

### 4.1 `sandbox-runner` 是 Docker 客户端

`sandbox-runner` 是常驻服务容器：

```yaml
sandbox-runner:
  image: ${ONEFOLD_IMAGE}
  command: ["python", "-m", "app.sandbox_runner"]
  volumes:
    - ./data:${SANDBOX_HOST_DATA_DIR}
    - /var/run/docker.sock:/var/run/docker.sock
  expose: ["8010"]
  group_add:
    - "${DOCKER_GID}"
  cap_drop: ["ALL"]
  security_opt: ["no-new-privileges"]
  read_only: true
  tmpfs:
    - /tmp:rw,noexec,nosuid,nodev,size=32m
```

它通过 `docker.from_env()` 默认连接 `unix:///var/run/docker.sock`，调用宿主机 Docker API 创建子容器。

### 4.2 `/var/run/docker.sock` 是什么

它是宿主机 Docker Daemon 暴露的 **Unix Domain Socket**，不是 TCP 端口，也不是普通数据文件。

```text
宿主机 dockerd 创建并监听 /var/run/docker.sock
        ↑
Docker CLI / Python SDK 通过该 socket 发送 REST API 请求
        ↑
runner 容器 bind mount 了宿主机 socket
```

容器内路径：

```text
宿主机 /var/run/docker.sock
    ↕ bind mount
runner 容器 /var/run/docker.sock
```

挂载后，容器内看到的仍是宿主机同一个 socket，不是复制文件。

### 4.3 `DOCKER_GID` 的作用

宿主机 socket 通常是：

```text
srw-rw---- root docker /var/run/docker.sock
```

runner 容器里的进程运行用户是镜像的 `appuser`（uid 10001），不在 `docker` 组里，直接连接会：

```text
PermissionError: [Errno 13] Permission denied: '/var/run/docker.sock'
```

服务器通过：

```bash
stat -c '%g' /var/run/docker.sock
```

取得 socket 的 gid，写入 `.env` 的 `DOCKER_GID`；compose `group_add` 将该 gid 加入 runner 进程的附加组，从而允许打开 socket。

配合关系：

```text
docker.sock → 通往 Docker Daemon 的通信入口
DOCKER_GID → 打开这个入口所需的分组权限
```

### 4.4 调用流程

```mermaid
sequenceDiagram
  participant App as onefold-app
  participant R as sandbox-runner 容器
  participant Sock as 宿主机 /var/run/docker.sock
  participant D as 宿主机 dockerd
  participant C as onefold-sbx 子容器

  App->>R: POST /run（代码 / 语言 / 会话 / timeout / token）
  R->>R: token 校验 + 并发信号量 + 排队超时
  R->>Sock: Docker API 请求
  Sock->>D: POST /containers/create + /start
  D-->>R: 容器已创建/启动
  R->>D: wait(timeout) + logs
  D->>C: 执行用户代码
  C-->>D: stdout / stderr / exit_code
  D-->>R: 日志与状态
  R->>D: kill（超时）/ remove(force=True)
  D->>C: 销毁容器
  R-->>App: exit_code / stdout / stderr / duration / timed_out / artifacts 元数据
```

### 4.5 高权限边界

挂载 `docker.sock` 等价于授予容器访问宿主 Docker API 的能力，理论上可管理任何容器、挂载宿主目录、影响其他容器。

当前约束：

- 只有 `sandbox-runner` 挂 socket，`app` 和其他 worker 不挂；
- runner 只暴露内部端口 `8010`，不发布公网；
- `/run` 要求 `X-Sandbox-Token`，与 `SANDBOX_RUNNER_TOKEN` 常量时间比较；
- runner 容器本身 `read_only`、`cap_drop: ALL`、`no-new-privileges`；
- 但这些措施不能消除 socket 访问权的高权限本质，runner 必须作为**受信任组件**。

---

## 5. 子容器创建与安全参数

### 5.1 调用前校验

模型发起 `run_code` / `run_skill_script` 后，app 侧先做：

- 身份校验：`owner_key`、`conversation_id`；
- `run_code`：游客拒绝（`guest_code_denied`），登录用户才允；
- 代码校验：非空、不超过 100KB、语言归一为 python/bash/node；
- Skill 校验：必须在当前会话选中、可见启用、脚本位于 `scripts/`、后缀合法、游客只能公共 Skill；
- 每日配额：`services/sandbox/quota.py`，上海自然日，内存计数；
  - 登录用户默认 1000 次/日；
  - 游客默认 100 次/日；
  - 0 表示不限制；进程重启清零，单副本假设；
- 调用前记录工作区快照（仅登录用户）；
- 通过内部 HTTP 调 runner，带 `X-Sandbox-Token`，客户端 `trust_env=False`；
- runner 侧并发信号量默认 1，排队超 30s 返回 429。

### 5.2 子容器参数

| 维度 | 当前配置 |
|---|---|
| 镜像 | `SANDBOX_PYTHON_IMAGE`，默认 `onefold-sandbox:py312` |
| 网络 | `network_mode = "none"` |
| 根文件系统 | `read_only = true` |
| IPC | `ipc_mode = "none"` |
| 能力 | `cap_drop = ["ALL"]` |
| 提权 | `no-new-privileges`；可选 `SANDBOX_APPARMOR` |
| 用户 | `10001:10001`（镜像内 `sandbox` 用户） |
| 工作目录 | `/workspace` |
| 环境变量 | 只有 `HOME=/tmp`、`PYTHONDONTWRITEBYTECODE=1` |
| init | `init = true`（tini/init，处理信号和僵尸进程） |
| 内存 | 登录 256MB / 游客 128MB；无额外 swap |
| CPU | `nano_cpus = 0.5 * 1e9` |
| 进程数 | `pids_limit = 64` |
| 文件描述符 | `nofile 128:128` |
| 单文件写入 | `fsize 16MB` |
| core dump | 0 |
| 超时 | 登录 20s / 游客 10s；执行器硬上限 60s；超时 `kill` |
| 日志 | Docker JSON 日志轮转 1MB × 1 |
| 清理 | `finally` 中 `remove(force=True)`；`run_code` 临时脚本删除 |
| 权限 | 不传宿主 `.env`、API Key、数据库地址 |

### 5.3 挂载

#### 挂载不是什么：不是容器根目录

给容器挂载工作区，**不是把宿主目录挂成容器根目录 `/`**，而是挂到容器内的 `/workspace` 子目录作为挂载点。容器根 `/` 仍来自 `onefold-sandbox` 镜像的只读层（`read_only=true`）；`WORKDIR /workspace` 只是默认工作目录，不是根目录。

```text
宿主机
data/workspaces/<conversation_id>/
├── report.md
├── charts/a.png
├── uploads/...
├── artifacts/...
└── .onefold/
    ├── runs/run-xxx.py
    └── output/xxx.log
        │
        │ bind mount
        ▼
容器内部
/
├── usr/local/bin/python       ← 来自 onefold-sandbox 镜像，只读
├── usr/local/lib/...          ← 镜像里的依赖，只读
├── bin/bash / poppler-utils   ← 镜像内容，只读
├── skills/<skill_id>/...      ← 额外只读挂载
├── tmp/                       ← tmpfs，64MB，容器销毁即丢
└── workspace/                 ← bind mount 宿主机当前会话工作区
    ├── report.md
    ├── charts/a.png
    └── .onefold/runs/run-xxx.py
```

#### 挂载是什么：按会话隔离的持久工作区

工作区按 `conversation_id` 划分，不是按“单次容器”划分：

```text
同一个 conversation_id 的多次 run：
run 1 → data/workspaces/<cid>/report.md 生成
run 2 → 仍是同一个 /workspace，可以看到 report.md 并继续修改
run 3 → 仍共享同一工作区
```

- 同一会话内的多轮代码执行、文件工具、前端预览共享同一个工作区；
- 不同会话之间按 `conversation_id` 隔离；
- `owner_key` 用于校验会话归属，不是目录名的一部分；
- 工作区不会在单次容器执行结束后删除，默认 `SANDBOX_WORKSPACE_TTL_DAYS`（30 天不活跃）才清理。

#### 登录用户与游客

登录用户：

```text
宿主 data/workspaces/<conversation_id> → 容器 /workspace（rw）
宿主 data/skills/<skill_id>          → 容器 /skills/<skill_id>（ro）
容器 /tmp                            → tmpfs 64MB（noexec/nosuid/nodev）
```

游客：

```text
不挂载宿主工作区
容器 /workspace → tmpfs 32MB
容器 /tmp       → tmpfs 64MB
仅有选中的 Skill 目录只读挂载
```

#### 文件生命周期区分

| 路径 | 宿主是否持久化 | 生命周期 |
|---|---|---|
| `/workspace/report.md` | 是，宿主会话工作区 | 会话期间持续存在，30 天不活跃清理 |
| `/workspace/artifacts/...` | 是，且注册时复制到 `data/artifacts/<id>/` | 工作区 + artifact 独立副本 |
| `/workspace/.onefold/runs/` | 是，临时运行目录 | 每次 run 脚本执行后删除；每轮结束清理 |
| `/workspace/.onefold/output/` | 是，临时完整日志 | 每轮结束清理 |
| `/tmp/xxx` | 否，容器内 tmpfs | 容器销毁即丢 |
| 游客 `/workspace` | 否，容器内 tmpfs | 容器销毁即丢 |

#### 工作区创建前检查

- 目录不能是 symlink；
- 总大小不超过 256MB（`.onefold` 目录不计入）；
- 模型无法指定宿主路径，只能使用虚拟路径 `/workspace`、`/skills`；
- 宿主侧 app 文件工具与 runner 均做路径/ID 校验。

### 5.4 当前没有目录锁

代码中没有 `flock` 或 per-workspace 锁。并发控制依赖：

- app 的 `principal_lock(owner_key)`：同一用户串行；
- runner 全局并发信号量：默认同时只跑 1 个沙箱。

这是外层并发控制，不是真正的工作区锁；多副本或其它写入入口并发时需要注意。

---

## 6. 镜像内容与依赖注入

### 6.1 沙箱镜像构成

`sandbox/Dockerfile`：

```dockerfile
FROM node:20-slim AS node-runtime

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /tmp/requirements-sandbox.txt
RUN pip install --no-cache-dir -r /tmp/requirements-sandbox.txt \
    && rm /tmp/requirements-sandbox.txt \
    && useradd -M -u 10001 sandbox

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
# 创建 nodejs / npm / npx 软链接

WORKDIR /workspace
```

镜像内包含：

- Python 3.12；
- `numpy/pandas/Pillow/pypdf/pdfplumber/python-docx/openpyxl/python-pptx/beautifulsoup4/lxml/markdown/jinja2/PyYAML/tabulate`；
- `poppler-utils`：`pdftotext` / `pdftoppm`；
- Node.js 20 + npm/npx；
- 用户 `sandbox`：uid 10001。

明确不放入：

- RapidOCR / ONNX / OpenCV / 视觉模型 / embedding / 大模型；
- LibreOffice；
- 外网下载与运行时 `pip/npm install`。

### 6.2 依赖如何进入子容器

- 镜像在 CI 构建时已完成依赖安装；
- 子容器 `containers.create(image=SANDBOX_PYTHON_IMAGE)` 后，Docker 使用该镜像的只读层作为根文件系统；
- 代码文件由 runner 提前写入宿主工作区 `.onefold/runs/run-*`，通过 `/workspace` bind mount 进入容器；
- Skill 脚本来自只读 `/skills/<id>` 挂载；
- 子容器不会继承 runner/app 的 Python 环境，也不会从 runner 容器拷贝依赖；
- 需要新增依赖时必须改 `sandbox/requirements.txt` / `Dockerfile`，重新构建推送镜像，部署时宿主机拉新镜像。

代码执行命令：

```text
python -I -B /workspace/.onefold/runs/run-xxx.py
bash /workspace/.onefold/runs/run-xxx.sh
node /workspace/.onefold/runs/run-xxx.js
```

---

## 7. 工作区文件、快照与模型同步

### 7.1 文件存放位置

```text
data/
├── workspaces/
│   └── <conversation_id>/
│       ├── report.md
│       ├── charts/a.png
│       ├── uploads/...
│       ├── artifacts/...
│       └── .onefold/
│           ├── runs/       # 临时运行脚本，执行后删
│           └── output/     # 截断时的完整日志，每轮清理
├── artifacts/
│   └── <artifact_id>/
│       └── <filename>      # 从 workspace/artifacts 复制
└── attachments/...
```

对应关系：

- 容器内 `/workspace` ↔ 宿主 `data/workspaces/<conversation_id>`；
- 路径按 `conversation_id` 隔离，`owner_key` 用于校验会话归属；
- 工作区 30 天不活跃（`SANDBOX_WORKSPACE_TTL_DAYS`）会被定时清理任务删除，默认每小时检查一次；
- 游客没有宿主工作区，容器内 `/workspace` 是 tmpfs，结束即销毁。

### 7.2 快照对比

`sandbox_tool` 在 `run_code` / `run_skill_script` 前后调用 `workspace.snapshot_files()`：

```python
{
  "/workspace/report.md": (mtime_ns, size),
  "/workspace/charts/a.png": (mtime_ns, size),
}
```

规则：

- 只对登录用户、有会话时做；游客返回 `{}`；
- 只记录普通文件；
- 跳过符号链接、非普通文件、`.onefold/`、根级 `artifacts/`；
- 对比 `before` 和 `after`：
  - `after` 有、`before` 无 → `created`；
  - `(mtime_ns, size)` 不同 → `modified`；
  - 相同 → 忽略；
  - 删除文件不生成 FileRef；
- 最多生成 20 个 FileRef，按虚拟路径排序截断；
- 快照指纹不是内容哈希，极端情况下同 size 同 mtime 可能漏检。

### 7.3 前端同步链路

执行完成后：

```text
runner 返回
  ├─ artifacts 元数据（仅 artifacts/ 目录）
  ├─ stdout / stderr / exit_code / duration / timed_out
  └─ ...
app 侧：
  ├─ before/after 快照 diff → workspace FileRef
  ├─ register_artifacts → 复制到 data/artifacts + 写 artifacts 表
  ├─ data.files = workspace FileRef + artifact FileRef
  ├─ SSE tool_result.detail = data
  └─ ToolCall.data_json = data
前端：
  └─ toolFiles(ev.detail) → MessageFileCard → 预览 / 下载
```

FileRef 两种来源：

| source | preview_url | 后端读取位置 |
|---|---|---|
| `workspace` | `/api/conversations/{cid}/workspace/{path}?inline=1` | `data/workspaces/<cid>/...` 实时原文件 |
| `artifact` | `/api/artifacts/{id}?inline=1` | `data/artifacts/<id>/<filename>` 注册时副本 |

### 7.4 模型同步链路

模型回填只使用 `result.text`：

```python
tool_msg = {
    "role": "tool",
    "tool_call_id": call["id"],
    "name": fn["name"],
    "content": result.text,
}
```

`_render()` 生成的文本只包含：

```text
[exit 0 · 1234ms]
stdout:
...
stderr:
...
（输出已截断）
```

因此：

- `files` / `artifacts` 不会自动拼入模型上下文；
- 模型是否知道生成文件存在，取决于：
  - 代码 stdout 是否打印路径；
  - 之前回答是否提到文件名；
  - 模型是否主动调用 `list_files` / `read_file`；
  - 用户消息是否说明文件名/路径；
- 模型要读取文本文件：
  - `list_files("/workspace")`；
  - `read_file("/workspace/xxx")`（默认 2000 行、上限 5000 行、单文件 1MB）；
- 图片：`analyze_image(path="/workspace/...")`；
- PDF/Word/Excel 等二进制：`run_code` 用镜像内 `pypdf/python-docx/openpyxl` 解析；
- 用户说“这个预览文件”时没有当前打开文件指针，模型没有固定上下文，需自己 list 或询问。

当前缺口/改进建议：

1. `_render` 在 `result.files` 非空时可追加生成文件列表到模型文本；
2. 每轮向模型注入当前工作区文件摘要（名称/大小/修改时间，限制数量）；
3. 前端把当前打开的预览文件作为隐藏 `model_context` 传给后端，解决“这个文件”的指代问题；
4. `list_files` 返回 mtime，方便模型判断最近文件。

---

## 8. Artifacts 机制

### 8.1 判定标准

Artifacts 目前不是智能判定，而是**目录约定**：

```text
/workspace/artifacts/**  → artifact 候选
/workspace/其他路径      → 普通 workspace 文件
```

收集逻辑在 `sandbox_runner/runtime_paths.py:collect_artifacts()`：

- 递归扫描 `/workspace/artifacts/`；
- 只收普通文件；目录跳过、符号链接跳过；
- 单文件 > 50MB 跳过（实际容器还受 fsize 16MB 限制）；
- 路径排序后最多收集 20 个；
- 游客不收集。

### 8.2 为什么有 artifacts

| 对比 | workspace 文件 | artifact |
|---|---|---|
| 定位 | 沙箱/会话工作目录 | 明确交付产物 |
| 目录 | 整个 `/workspace` | 只收 `/workspace/artifacts/` |
| 持久性 | 工作区 30 天不活跃会被清理 | 注册时复制副本到 `data/artifacts` |
| 标识 | 虚拟路径 | artifact_id + DB 行 |
| URL | `/api/conversations/{cid}/workspace/...` | `/api/artifacts/{id}` |
| 审计 | 无独立记录 | `artifacts` 表：owner / conversation / run / sha256 / size / mime / expires_at |
| 去重 | 无 | owner + conversation + sha256 + filename 去重 |
| 预览 | 实时原文件 | 注册时副本 |

当前原则可以理解为：

- 工作区文件负责“本次会话工作文件和即时预览”；
- artifacts 负责“稳定交付副本 + 下载 URL + 审计/去重”。

### 8.3 当前问题/评审点

1. **约定不显式**：系统提示词和 `run_code` 描述没有明确要求“交付物写入 `/workspace/artifacts/`”，模型可能把成果写到 `/workspace` 根目录；
2. **写入无内容筛选**：只要写进 artifacts/ 就被收集，中间文件也会成为 artifact；
3. **全目录扫描**：每次沙箱执行后扫整个 artifacts/，通过 sha256+filename 去重；不是只扫描本次新增/修改；
4. **`write_file` 写 artifacts/ 不立即登记**：artifact 收集只发生在 `run_code`/`run_skill_script` 之后，单独 `write_file` 只生成 workspace FileRef；
5. **过期清理**：`expires_at` 记录 30 天，但当前未发现对应自动清理任务；
6. **是否保留 artifacts**：
   - 保留则建议在系统提示/工具描述里明确路径约定；
   - 不保留则要放开快照对根级 `artifacts/` 的排除，并统一为 workspace FileRef 模型。

---

## 9. 外部 HTTP 接口与健康检查

`backend/app/sandbox_runner/server.py`：

- `GET /healthz`：除进程存活外，还执行 `docker.from_env().ping()`，确认能访问宿主 Docker socket；失败返回 503；
- `POST /run`：
  - 校验 `X-Sandbox-Token`，常量时间比较；
  - 获取全局并发信号量，等待超时 30s 返回 429；
  - 通过线程池调用 `docker_exec.run_sandbox()`；
  - `SandboxRunError` 返回 400。

app 客户端 `services/sandbox/client.py`：

- `trust_env=False`，绕过系统代理；
- 客户端超时 `max(30, payload.timeout_s + 15)`；
- 失败转 `SandboxUnavailable`，工具层返回“沙箱不可用”文本，不阻断聊天。

---

## 10. 安全边界清单

1. **app 容器不挂 docker.sock**；
2. **只有 sandbox-runner 挂 docker.sock**，且 `/run` 有内部 token；
3. **子容器**：`network none`、只读根、非 root、`cap_drop ALL`、`no-new-privileges`、`init: true`、资源上限、`apparmor` 可选；
4. **挂载最小化**：只挂当前会话工作区 + 选中 Skill 只读目录；
5. **环境变量最小化**：子容器只有 `HOME=/tmp`、`PYTHONDONTWRITEBYTECODE=1`，不透传宿主密钥；
6. **路径安全**：app 文件工具使用逐级 `O_NOFOLLOW`，拒绝 `..`、绝对路径、symlink；
7. **游客限制**：不能 `run_code`，只能跑公共 Skill 脚本；无宿主持久化；
8. **超时清理**：容器超时 `kill` + `remove(force=True)`；临时运行脚本删除；
9. **高权限边界**：runner 挂 docker.sock，等价高权限；runner 被攻破可影响宿主机 Docker，必须视为受信任组件；
10. **共享内核**：普通 Docker 隔离，不是 microVM/gVisor 强隔离。

---

## 11. 已知限制与待决策项

### 11.1 已知限制

1. 每日配额、并发锁、RunRegistry 都是进程内状态，单副本假设；
2. 没有 per-workspace 锁，依赖同用户串行 + runner 全局并发；
3. 快照只检测新增/修改，不检测删除；指纹是 `(mtime_ns, size)` 不是哈希；
4. 模型不会自动收到生成文件清单/FileRef；
5. artifacts 目录约定目前隐式，且写入无内容筛选；
6. artifacts 有 `expires_at` 但没有自动清理任务；
7. 子容器镜像依赖构建时固定，运行时不能 `pip/npm install`；
8. Docker 隔离共享内核，不是强多租户隔离。

### 11.2 建议评审决策

| 决策项 | 建议 |
|---|---|
| artifacts 是否保留 | 二选一：① 明确提示词约定 + 只收集本次变更；② 简化合并为 workspace 文件，取消 artifacts 特殊目录 |
| 模型是否感知生成文件 | 建议在工具文本追加文件列表，或每轮注入工作区摘要 |
| “当前预览文件”指代 | 建议前端通过隐藏 `model_context` 传当前打开文件路径 |
| 目录锁 | 多副本前补 per-conversation 锁，或确保同一会话串行 |
| artifact 清理 | 增加按 `expires_at` 的清理任务 |
| 配额/并发 | 多副本前迁移到 DB/Redis |

---

## 12. 代码位置速查

| 模块 | 路径 |
|---|---|
| 沙箱工具入口 | `backend/app/agent/tools/sandbox_tool.py` |
| 沙箱内部客户端 | `backend/app/services/sandbox/client.py` |
| 配额 | `backend/app/services/sandbox/quota.py` |
| 工作区与快照 | `backend/app/services/sandbox/workspace.py` |
| 路径安全 | `backend/app/services/sandbox/path_safety.py` |
| Runner HTTP 服务 | `backend/app/sandbox_runner/server.py` |
| Docker 子容器执行器 | `backend/app/sandbox_runner/docker_exec.py` |
| 产物收集 / Skill 挂载 | `backend/app/sandbox_runner/runtime_paths.py` |
| 工作区文件 API | `backend/app/api/chat/files.py` |
| Artifact 存储登记 | `backend/app/services/artifacts/store.py` |
| 统一 FileRef | `backend/app/services/files/refs.py` |
| 沙箱镜像 | `sandbox/Dockerfile`、`sandbox/requirements.txt` |
| 主镜像 | `Dockerfile` |
| compose 编排 | `docker-compose.yml` |
| CI 构建部署 | `.github/workflows/deploy.yml`、`deploy.sh` |
| 前端文件展示 | `frontend/src/components/chat/MessageFileCard.tsx`、`frontend/src/lib/chat.ts` |
| 前端 SSE 消费 | `frontend/src/hooks/useChatStream.ts` |
