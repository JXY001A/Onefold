import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { appendFileParts, appendTextPart, cancelRun, toolFiles, type ChatMessage, type ToolRun } from "../lib/chat";
import type { ActivityPatch, ActivityState, ActivityTool, RunActivity } from "../lib/activity";
import type { FileRef } from "../lib/files";
import type { ModelContextItem } from "../lib/modelContext";
import { HttpError, isQuotaError, streamChat } from "../lib/sse";
import { toolLabel, toolTarget } from "../lib/tools";

type Options = {
  /** 消息状态由页面持有：历史加载与流式追加都写同一份 */
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  /** 当前会话 ID；null 表示新会话（首轮结束后由 meta 事件回填） */
  conversationId: string | null;
  /** 首轮由后端新建会话后回填 ID，页面据此记住当前会话 */
  onConversation: (id: string) => void;
  /** 真正开始发送前回调：用于绑定本次流的目标会话，避免切换会话后写错消息列表 */
  onStreamStart?: (conversationId: string | null) => void;
  /** 一轮结束后回调（刷新侧栏排序、标题与配额） */
  onRoundDone?: () => void;
};

const FRAME_BUFFER_LIMIT = 60;
const FRAME_SMALL_MAX = 30;
const FRAME_LARGE_MAX = 80;

function nextFrame(callback: () => void): () => void {
  if (
    typeof document !== "undefined" &&
    document.visibilityState !== "hidden" &&
    typeof requestAnimationFrame === "function"
  ) {
    const id = requestAnimationFrame(callback);
    return () => cancelAnimationFrame(id);
  }
  const id = window.setTimeout(callback, 33);
  return () => window.clearTimeout(id);
}

/** 流式对话状态机：运行状态、活动阶段、错误与中止收在这里，消息由页面持有。 */
export function useChatStream({ setMessages, conversationId, onConversation, onStreamStart, onRoundDone }: Options) {
  const [running, setRunning] = useState(false);
  const [activity, setActivity] = useState<RunActivity | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 游客免费轮次用完：后端在鉴权阶段直接 403，本轮不会落库 */
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const runIdRef = useRef<string | null>(null);
  const runningRef = useRef(false);
  const activityRef = useRef<RunActivity | null>(null);
  const pendingTextRef = useRef("");
  const cancelFrameRef = useRef<(() => void) | null>(null);
  const scheduledRef = useRef(false);
  const scheduleRef = useRef<() => void>(() => {});
  const terminalRef = useRef(false);
  const doneRef = useRef(false);
  const drainWaitersRef = useRef<Array<() => void>>([]);

  const patchLast = useCallback(
    (fn: (m: ChatMessage) => ChatMessage) => {
      setMessages((prev) => {
        const idx = prev.map((m) => m.role).lastIndexOf("assistant");
        if (idx < 0) return prev;
        const next = prev.slice();
        next[idx] = fn(next[idx]);
        return next;
      });
    },
    [setMessages],
  );

  const updateActivity = useCallback((patch: ActivityPatch, reset = false) => {
    const base = reset ? null : activityRef.current;
    const now = Date.now();
    const next: RunActivity = {
      state: patch.state ?? base?.state ?? "queued",
      text: patch.text ?? base?.text ?? "",
      step: patch.step !== undefined ? patch.step : (base?.step ?? null),
      maxSteps: patch.maxSteps !== undefined ? patch.maxSteps : (base?.maxSteps ?? null),
      tool: patch.tool !== undefined ? patch.tool : (base?.tool ?? null),
      startedAt: base?.startedAt ?? now,
      updatedAt: now,
    };
    activityRef.current = next;
    setActivity(next);
  }, []);

  const clearActivity = useCallback(() => {
    activityRef.current = null;
    setActivity(null);
  }, []);

  const cancelScheduled = useCallback(() => {
    cancelFrameRef.current?.();
    cancelFrameRef.current = null;
    scheduledRef.current = false;
  }, []);

  const flush = useCallback(
    (all = false) => {
      cancelScheduled();
      const buffer = pendingTextRef.current;
      if (!buffer) return;
      let chunk = buffer;
      if (!all && buffer.length > FRAME_BUFFER_LIMIT) {
        const maxTake = buffer.length > 1200 ? FRAME_LARGE_MAX : FRAME_SMALL_MAX;
        const take = Math.min(maxTake, Math.max(4, Math.ceil(buffer.length * 0.15)));
        chunk = buffer.slice(0, take);
        pendingTextRef.current = buffer.slice(take);
      } else {
        pendingTextRef.current = "";
      }
      patchLast((m) => appendTextPart(m, chunk));
      if (pendingTextRef.current) {
        scheduleRef.current();
      } else if (drainWaitersRef.current.length > 0) {
        const waiters = drainWaitersRef.current;
        drainWaitersRef.current = [];
        waiters.forEach((resolve) => resolve());
      }
    },
    [cancelScheduled, patchLast],
  );

  const scheduleFlush = useCallback(() => {
    if (scheduledRef.current) return;
    // 页面不可见时 rAF 会暂停，直接落完缓冲，避免后台任务看起来卡住
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      flush(true);
      return;
    }
    scheduledRef.current = true;
    cancelFrameRef.current = nextFrame(() => {
      cancelFrameRef.current = null;
      scheduledRef.current = false;
      flush(false);
    });
  }, [flush]);

  scheduleRef.current = scheduleFlush;

  useEffect(() => {
    const onVisibility = () => {
      if (!pendingTextRef.current) return;
      if (document.visibilityState === "hidden") flush(true);
      else scheduleRef.current();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      cancelScheduled();
    };
  }, [cancelScheduled, flush]);

  useEffect(() => {
    if (!runningRef.current) {
      pendingTextRef.current = "";
      cancelScheduled();
      clearActivity();
    }
  }, [conversationId, cancelScheduled, clearActivity]);

  const rollback = useCallback(() => {
    pendingTextRef.current = "";
    cancelScheduled();
    setMessages((prev) => {
      const next = prev.slice();
      const tail = next[next.length - 1];
      if (tail?.role === "assistant" && !tail.content) next.pop();
      if (next[next.length - 1]?.role === "user") next.pop();
      return next;
    });
  }, [cancelScheduled, setMessages]);

  const send = useCallback(
    async (
      text: string,
      skillIds?: string[],
      attachmentIds?: string[],
      attachmentFiles?: FileRef[],
      knowledgeRefs?: { page_id: string; title?: string }[],
      onAccepted?: () => void,
      modelContext?: ModelContextItem[],
    ) => {
      const content = text.trim();
      if ((!content && !attachmentFiles?.length && !knowledgeRefs?.length) || running || quotaExceeded) return;

      // 绑定本次流目标会话：消息更新按会话缓存写入，切换会话时不会污染其他会话视图
      onStreamStart?.(conversationId);
      setError(null);
      pendingTextRef.current = "";
      cancelScheduled();
      terminalRef.current = false;
      doneRef.current = false;
      updateActivity({ state: "queued", text: "已提交，等待执行…", tool: null }, true);

      let userMessage: ChatMessage = {
        role: "user",
        content: "",
        parts: [],
        createdAt: new Date().toISOString(),
      };
      if (content) userMessage = appendTextPart(userMessage, content);
      if (attachmentFiles?.length) userMessage = appendFileParts(userMessage, attachmentFiles);
      if (knowledgeRefs?.length) {
        userMessage = {
          ...userMessage,
          knowledge: knowledgeRefs.map((item) => ({ page_id: item.page_id, title: item.title || item.page_id })),
        };
      }
      setMessages((prev) => [
        ...prev,
        userMessage,
        { role: "assistant", content: "", parts: [], tools: [] },
      ]);

      const controller = new AbortController();
      ctrl.current = controller;
      runningRef.current = true;
      setRunning(true);

      try {
        for await (const ev of streamChat(
          {
            message: content,
            conversation_id: conversationId ?? undefined,
            skill_ids: skillIds,
            attachment_ids: attachmentIds?.length ? attachmentIds : undefined,
            knowledge_refs: knowledgeRefs?.length
              ? knowledgeRefs.map((item) => ({ page_id: item.page_id, mode: "reference" }))
              : undefined,
            model_context: modelContext?.length ? modelContext : undefined,
          },
          { signal: controller.signal },
        )) {
          if (ev.type === "queue") {
            updateActivity({ state: "queued", text: "排队等待执行…", tool: null });
          } else if (ev.type === "meta") {
            runIdRef.current = ev.runId;
            if (ev.conversationId) onConversation(ev.conversationId);
            // 服务端已接收本轮（run 已创建、附件已绑定），此时才清空草稿与附件
            onAccepted?.();
            // 把本轮 run/turn 写回刚插入的用户与助手占位消息，供轮次锚点即时定位
            setMessages((prev) => {
              const next = prev.slice();
              for (let index = next.length - 1; index >= 0; index -= 1) {
                const role = next[index]?.role;
                if (role !== "user" && role !== "assistant") continue;
                next[index] = {
                  ...next[index],
                  runId: ev.runId,
                  ...(ev.turnNo != null ? { turnNo: ev.turnNo } : {}),
                };
                if (role === "user") break;
              }
              return next;
            });
          } else if (ev.type === "activity") {
            // finalizing/thinking 不打断文本分帧消费；只有进入工具阶段需要先落完已有文本
            if (ev.state === "tool_running") flush(true);
            const tool: ActivityTool | null = ev.tool ?? null;
            updateActivity({
              state: ev.state as ActivityState,
              text: ev.text,
              step: ev.step,
              maxSteps: ev.maxSteps,
              tool,
            });
          } else if (ev.type === "token") {
            pendingTextRef.current += ev.delta;
            if (activityRef.current?.state !== "generating") {
              updateActivity({ state: "generating", text: "正在生成回答…", tool: null });
            }
            scheduleFlush();
          } else if (ev.type === "tool_call") {
            flush(true);
            const chip: ToolRun = { id: ev.id, name: ev.name, status: "running", args: ev.arguments };
            patchLast((m) => ({ ...m, tools: [...(m.tools ?? []), chip] }));
            const label = toolLabel(ev.name);
            updateActivity({
              state: "tool_running",
              text: `正在执行：${label}`,
              tool: { name: ev.name, label, target: toolTarget(ev.arguments) },
            });
          } else if (ev.type === "tool_result") {
            flush(true);
            const files = toolFiles(ev.detail);
            patchLast((m) => {
              let next: ChatMessage = {
                ...m,
                tools: (m.tools ?? []).map((t) =>
                  t.id === ev.id ? { ...t, status: ev.ok ? "ok" : "error", summary: ev.summary, data: ev.detail } : t,
                ),
              };
              if (files.length) next = appendFileParts(next, files);
              return next;
            });
            updateActivity({ state: "thinking", text: "工具已完成，模型继续思考…", tool: null });
          } else if (ev.type === "citation") {
            patchLast((m) => ({ ...m, citations: ev.items }));
          } else if (ev.type === "error") {
            flush(true);
            terminalRef.current = true;
            setError(ev.message);
            updateActivity({ state: "error", text: "运行出错", tool: null });
          } else if (ev.type === "cancelled") {
            flush(true);
            terminalRef.current = true;
            updateActivity({ state: "cancelled", text: "已停止", tool: null });
          } else if (ev.type === "done") {
            terminalRef.current = true;
            doneRef.current = true;
            if (!pendingTextRef.current) {
              updateActivity({ state: "done", text: "已完成", tool: null });
            }
          }
        }
        if (doneRef.current && !controller.signal.aborted) {
          if (pendingTextRef.current) {
            updateActivity({ state: "finalizing", text: "正在整理结果…", tool: null });
            await new Promise<void>((resolve) => {
              if (pendingTextRef.current) {
                drainWaitersRef.current.push(resolve);
                scheduleFlush();
              } else {
                resolve();
              }
            });
          }
          if (!controller.signal.aborted) {
            updateActivity({ state: "done", text: "已完成", tool: null });
          }
        } else if (!terminalRef.current && !controller.signal.aborted) {
          flush(true);
          setError("连接意外中断，任务可能未完成，请重试");
          updateActivity({ state: "error", text: "连接中断", tool: null });
        }
      } catch (e) {
        const err = e as Error;
        if (isQuotaError(err)) {
          setQuotaExceeded(true);
          rollback();
          clearActivity();
        } else if (err instanceof HttpError && err.status === 401) {
          // 登录态失效：回滚本轮占位消息，保留草稿；全局弹窗负责重新登录
          rollback();
          clearActivity();
          setError(null);
        } else if (err.name !== "AbortError") {
          flush(true);
          setError(err.message);
          updateActivity({ state: "error", text: "运行出错", tool: null });
        }
      } finally {
        flush(true);
        runningRef.current = false;
        setRunning(false);
        ctrl.current = null;
        runIdRef.current = null;
        onRoundDone?.();
      }
    },
    [
      cancelScheduled,
      clearActivity,
      conversationId,
      flush,
      onConversation,
      onStreamStart,
      onRoundDone,
      patchLast,
      quotaExceeded,
      rollback,
      running,
      scheduleFlush,
      setMessages,
      updateActivity,
    ],
  );

  const abort = useCallback(() => {
    const runId = runIdRef.current;
    if (runId) void cancelRun(runId).catch(() => {});
    flush(true);
    updateActivity({ state: "cancelled", text: "正在停止…", tool: null });
    ctrl.current?.abort();
  }, [flush, updateActivity]);

  return { running, activity, error, quotaExceeded, resetQuota: () => setQuotaExceeded(false), send, abort };
}
