# 对话流式渲染与运行状态架构设计

> 版本：2026-12-15
> 状态：已实现（`MODEL_REASONING_EFFORT` 配置 + `activity` SSE 事件 + 前端限帧缓冲/增量 Markdown/智能滚动）
> 代码为准：`backend/app/services/llm.py`、`backend/app/agent/core/`、`backend/app/api/chat/chat.py`、`frontend/src/hooks/useChatStream.ts`、`frontend/src/components/common/StreamingMarkdown.tsx`、`frontend/src/components/chat/RunActivity.tsx`

## 1. 背景与目标

### 1.1 原问题

1. **模型思考阶段完全静默**：`deepseek-flash` 默认开启 thinking，复杂任务单步可能产生上万 reasoning token。前端只消费 `delta.content`，在思考阶段收不到任何事件，也没有状态提示，用户无法区分“正在运行 / 出错 / 卡死”。
2. **token 渲染卡顿与整块闪现**：原实现每收到一个 `token` 就 `setState`，触发整条消息列表重渲染；`MarkdownContent` 每个 token 都重新执行 ReactMarkdown + remark-gfm + remark-math + KaTeX；`MessageList` 每个 token 都 `scrollIntoView`。高 token 速率或网络突发大 chunk 时主线程被占满，表现为“卡一下然后闪出一大坨”。
3. **流式 Markdown 不稳定**：代码围栏、行内代码、公式未闭合时整篇重新解析，容易出现布局跳动。
4. **错误/中断不可见**：流异常结束或没有收到终态事件时，前端可能静默回到空白。
5. **自动滚动干扰阅读**：用户向上回看历史时仍被强行拉到底部。

### 1.2 设计目标

- 任意时刻用户都能看到“当前正在做什么、第几步、已运行多久”。
- 高 token 频率下限制 React 渲染频率，稳定在帧节奏内，不卡顿。
- 突发大块文本也按帧平滑消费，不一次性闪出整段。
- 长 Markdown 回答只重解析变化尾部，稳定段落缓存渲染。
- 用户向上滚动时停止跟随，提供“回到底部”。
- 流异常、连接中断、用户停止都有明确终态，不再无限空白。
- 不向前端暴露模型推理正文，只展示状态。

## 2. 总体架构

```mermaid
flowchart TB
  subgraph Backend["后端（FastAPI / Agent Runtime）"]
    Config["Settings<br/>MODEL_REASONING_EFFORT=low"]
    LLM["services/llm.py<br/>stream_with_tools<br/>reasoning_effort + reasoning_content 心跳"]
    Runtime["AgentRuntime<br/>thinking / generating / finalizing"]
    ToolStep["tool_step.run_tool_calls<br/>tool_running + 工具执行"]
    Chat["api/chat/chat.py<br/>SSE 转发 + error 事件 + finalizer"]
  end

  subgraph Protocol["SSE 协议（/api/chat）"]
    E1["queue / meta"]
    E2["activity<br/>state + text + step/max_steps + tool"]
    E3["token / tool_call / tool_result / citation"]
    E4["done / cancelled / error"]
  end

  subgraph Frontend["前端流式管线"]
    SSE["lib/sse.ts<br/>parseSSE / streamChat"]
    Hook["useChatStream<br/>事件路由 + 文本缓冲 + 活动状态机"]
    Buffer["可变缓冲 ref + rAF/隐藏页兜底<br/>自适应分帧消费"]
    Store["workspace store / setMessages<br/>每帧最多一次提交"]
    Activity["RunActivity<br/>阶段/步骤/工具/实时耗时"]
    Msg["MessageItem（memo）<br/>StreamingMarkdown 分块缓存"]
    Scroll["MessageList<br/>底部判断 + 回到底部"]
  end

  Config --> LLM --> Runtime
  Runtime --> ToolStep
  Runtime --> Chat
  Chat --> E1 & E2 & E3 & E4
  E1 & E2 & E3 & E4 --> SSE --> Hook
  Hook --> Activity
  Hook --> Buffer --> Store --> Msg --> Scroll
```

## 3. 后端设计

### 3.1 思考强度配置

配置项：

```env
# none | low | high | max；默认 low
MODEL_REASONING_EFFORT=low
```

路由规则：

| 配置值 | 请求参数 | 行为 |
|---|---|---|
| `none` / `off` / `disabled` | `reasoning_effort="none"` | 关闭 thinking |
| `low` / `minimal` | `reasoning_effort="low"` | 轻度思考（默认） |
| `high` / `medium` / `xhigh` | `reasoning_effort="high"` | 增强思考 |
| `max` / `ultra` | `reasoning_effort="max"` | 最大思考强度 |

实现位置：`backend/app/config.py`（归一与非法值校验）、`backend/app/services/llm.py`（`_reasoning_kwargs()` 透传到 `chat` / `stream_chat` / `stream_with_tools`）。

`stream_with_tools` 同时识别 `delta.reasoning_content`（或 `model_extra.reasoning_content`），仅按 1.5 秒节流发送 `activity(thinking)` 心跳，不转发推理正文。

### 3.2 事件协议

保留原有 SSE 事件不变，新增向后兼容的 `activity` 事件：

| 事件 | 方向 | 说明 |
|---|---|---|
| `queue` | 后端→前端 | 已拿到许可，位置 0 |
| `meta` | 后端→前端 | `run_id` / `model` / `conversation_id` |
| `activity` | 后端→前端 | 当前运行阶段、步骤、工具与展示文案 |
| `token` | 后端→前端 | 正文增量 |
| `tool_call` / `tool_result` | 后端→前端 | 工具执行与结果 |
| `citation` | 后端→前端 | 引用快照 |
| `done` / `cancelled` / `error` | 后端→前端 | 终态 |

`activity` 负载：

```json
{
  "state": "thinking | generating | tool_running | finalizing",
  "text": "模型思考中…",
  "step": 2,
  "max_steps": 40,
  "tool": {
    "name": "analyze_image",
    "label": "分析图片",
    "kind": "image_analyze",
    "target": "image.png"
  }
}
```

发射时机：

1. `AgentRuntime` 每步模型调用前：`thinking` + `step/max_steps`。
2. 本步首次收到正文 delta：`generating` + `step/max_steps`。
3. `stream_with_tools` 收到 reasoning 增量：节流发送 `thinking` 心跳。
4. `run_tool_calls` 执行工具前：`tool_running`，复用 `ToolDescriptor.display` 的 `label/kind/target`。
5. 工具完成后由下一步 `thinking` 覆盖；运行末尾发送 `finalizing`。
6. 异常时 `api/chat/chat.py` 捕获 runtime/请求异常，发送 `error` 事件并落库 `runs.error`，不再直接断流。

### 3.3 事件时序

```mermaid
sequenceDiagram
  autonumber
  participant UI as 前端 useChatStream
  participant API as /api/chat
  participant RT as AgentRuntime
  participant LLM as DeepSeek(stream)
  participant Tool as run_tool_calls

  UI->>API: POST /api/chat
  API-->>UI: queue
  API-->>UI: meta(run_id, conversation_id)
  API->>RT: run()
  RT-->>UI: activity(thinking, step=1, max_steps=40)
  RT->>LLM: stream_with_tools(reasoning_effort=low)
  LLM-->>RT: reasoning_content 增量
  RT-->>UI: activity(thinking) 心跳（节流）
  LLM-->>RT: tool_calls
  RT->>Tool: 执行工具
  Tool-->>UI: activity(tool_running, tool.display)
  Tool-->>UI: tool_call
  Tool-->>UI: tool_result
  RT-->>UI: activity(thinking, step=2)
  LLM-->>RT: content delta
  RT-->>UI: activity(generating)
  RT-->>UI: token × N
  RT-->>UI: activity(finalizing)
  RT-->>UI: done
```

## 4. 前端流式管线

### 4.1 事件路由与文本缓冲

`useChatStream` 不再在 `token` 事件里直接 `setMessages`，而是：

1. `token` 只追加到 `pendingTextRef` 并调度一次刷新。
2. 刷新通过 `requestAnimationFrame` 执行；页面隐藏时 rAF 暂停，改为直接 flush 全部缓冲。
3. 每帧从缓冲取出有限字符：
   - 缓冲 ≤ 60 字：一次提交完；
   - 缓冲 > 60 字：每帧提交 `clamp(15% 缓冲, 4, 30字)`；
   - 缓冲 > 1200 字：上限提升到 80 字/帧，避免长回答落后太多。
4. 每帧最多一次 `setMessages`，历史消息对象保持不变，配合 `memo` 避免整列表重渲染。
5. `activity(tool_running)`、`tool_call`、`tool_result`、`error`、`cancelled` 会立即 flush 已有正文再处理，保证文本与工具顺序一致。
6. `done` 时若仍有缓冲，不立即整块提交：切到 `finalizing`，继续按帧消费直到缓冲清空，再切到 `done` 并结束 `running`。
7. 用户点击停止时 flush 当前已生成内容、标记 `cancelled` 并断开流。

### 4.2 活动状态机

前端 `RunActivity` 状态：

| state | 展示 |
|---|---|
| `queued` | 排队等待执行… |
| `thinking` | 模型思考中… + `第 n/m 步` + 已运行时长 |
| `generating` | 正在生成回答… + 已运行时长 |
| `tool_running` | 正在执行：`<label>`「target」 + 已运行时长 |
| `finalizing` | 正在整理结果… |
| `done` | 已完成 · 用时 Xs |
| `cancelled` | 已停止 |
| `error` | 运行出错 + 具体错误提示 |

`RunActivity` 每秒本地刷新已运行时间，不把计时器状态放进消息 store，避免整条消息列表跟着重渲染。

### 4.3 Markdown 增量渲染

`StreamingMarkdown` 仅在当前 streaming 的最后一个文本块启用：

- `splitMarkdownBlocks` 按顶层空行分块，代码围栏和 `$$` 公式块内部不切分。
- 已稳定块用 `MarkdownContent` + `React.memo` 缓存，内容不变时跳过整块解析。
- 只有最后一个尾块随缓冲更新重新解析。
- 尾块通过 `completeStreamingMarkdown` 临时闭合未闭合的代码围栏与公式，减少半截语法导致的布局跳动。
- 流结束后 `showCaret` 关闭，恢复为一次性完整 Markdown 渲染，保证最终 DOM 与历史回放完全一致。
- `MarkdownContent` 增加自定义比较：仅当 `content` 或文件引用列表变化时才重新解析。

### 4.4 消息列表与滚动

- `MessageItem` 使用 `memo`；历史消息引用不变时跳过渲染，仅最后一条 streaming 消息更新。
- `MessageList` 维护 `stickRef` 与“回到底部”按钮：
  - 用户位于底部 80px 内，流式更新自动跟随；
  - 用户向上滚动后停止自动跟随，出现“回到底部”按钮；
  - 点击后平滑回到底部并恢复跟随；
  - 自动滚动通过 rAF 合并，且仅依赖消息/活动/状态/错误变化，不再每个 token 调用 `scrollIntoView`。

### 4.5 异常与兼容

- 后端异常：发送 `error` 事件，前端显示错误并把活动条切到 `error`。
- 流结束但未收到 `done / cancelled / error`：前端提示“连接意外中断，任务可能未完成，请重试”。
- 用户停止：先标记 `cancelled`，本地中断 fetch，并异步通知后端取消接口。
- 兼容旧事件：即使后端没有发 `activity`，前端也会由 `queue/meta/token/tool_call/tool_result/done` 推导基础状态。

## 5. 模块与文件

| 模块 | 文件 | 职责 |
|---|---|---|
| 配置 | `backend/app/config.py` | `MODEL_REASONING_EFFORT` 归一与校验 |
| 模型调用 | `backend/app/services/llm.py` | 透传 `reasoning_effort`；reasoning 心跳 activity |
| Runtime | `backend/app/agent/core/runtime.py` | thinking/generating/finalizing 事件 |
| 工具执行 | `backend/app/agent/core/tool_step.py` | tool_running 活动事件 |
| 聊天 API | `backend/app/api/chat/chat.py` | error 事件、异常落库 |
| SSE 解析 | `frontend/src/lib/sse.ts` | `activity` 事件解析与类型 |
| 活动模型 | `frontend/src/lib/activity.ts` | RunActivity 类型与默认文案 |
| 流状态机 | `frontend/src/hooks/useChatStream.ts` | 缓冲、限帧、活动状态、终态处理 |
| 活动条 | `frontend/src/components/chat/RunActivity.tsx` | 阶段/步骤/工具/耗时展示 |
| 流式 Markdown | `frontend/src/components/common/StreamingMarkdown.tsx` | 分块缓存与尾块闭合 |
| Markdown 渲染 | `frontend/src/components/common/MarkdownContent.tsx` | memo 比较，避免重复解析 |
| 消息渲染 | `frontend/src/components/chat/MessageItem.tsx` | memo + streaming 分支 |
| 消息列表 | `frontend/src/components/chat/MessageList.tsx` | 智能滚动与活动条入口 |

## 6. 验证

### 6.1 自动化测试

- 后端 `stream_with_tools` 透传 `reasoning_effort`，并能在 reasoning 增量时发出 `activity(thinking)`。
- `AgentRuntime` 事件序列包含 `thinking / tool_running / generating / finalizing`。
- 后端完整测试：`198 passed`。
- 前端 `npm run build` 通过。

### 6.2 浏览器实测

使用真实模型调用验证：

- 发送消息后状态依次显示：`排队等待执行…` → `模型思考中… 第 1/40 步 · 已运行 Xs` → `正在生成回答…` → `已完成 · 用时 Xs`。
- `running` 正确回落，无界面卡死。
- 工具调用阶段活动条显示工具名称与目标。
- 历史会话、消息和文件预览回归正常。

## 7. 已知限制与后续演进

1. **模型侧偶发无 reasoning 增量的长静默**：当前依赖每步初始 `thinking` 事件 + 前端本地计时器提示；后续可在后端加独立心跳任务，即使上游无 chunk 也每 3–5 秒发 activity 心跳。
2. **刷新恢复**：当前客户端断开仍会取消本轮运行；后续可持久化活动状态并支持重新连接/恢复。
3. **更高性能场景**：极长对话可引入列表虚拟化；当前通过 memo + 分块缓存已覆盖常规对话长度。
4. **模型强度策略**：现为全局配置；后续可按角色/任务预设（简单问答 `none/low`，复杂代码/规划 `high`）动态选择。
5. **细粒度工具输入流**：当前工具参数在 `tool_call` 时整体下发；后续可按协议流式展示参数生成过程。
