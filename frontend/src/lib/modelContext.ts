/** 界面回传给模型的隐藏上下文协议：与后端 app/services/model_context.py 对齐。 */

/** 后端白名单 kind：新增类型时前后端同步登记 */
export const MODEL_CONTEXT_KIND = {
  CHART_RETRY: "chart_retry",
} as const;

export type ModelContextKind = (typeof MODEL_CONTEXT_KIND)[keyof typeof MODEL_CONTEXT_KIND];

export type ModelContextItem = {
  kind: ModelContextKind;
  title?: string;
  payload: Record<string, unknown>;
};

/** 会话页监听该事件，把语义化消息与隐藏上下文一起发送给 /api/chat */
export const CHAT_CONTINUE_EVENT = "onefold:chat-continue";

export type ChatContinueDetail = {
  message: string;
  modelContext?: ModelContextItem[];
};

/** 发送后端的 spec 片段上限，低于后端 8000 字符限制，避免请求被拒 */
export const MODEL_CONTEXT_SPEC_EXCERPT_MAX = 6000;

export function dispatchChatContinue(detail: ChatContinueDetail): void {
  window.dispatchEvent(new CustomEvent<ChatContinueDetail>(CHAT_CONTINUE_EVENT, { detail }));
}

/** 把原始图表参数压缩成可回传的 spec 片段；超长时截断，保证 payload 在限额内。 */
export function specExcerpt(spec: unknown): string {
  if (typeof spec === "string") {
    const text = spec.trim();
    return text.length > MODEL_CONTEXT_SPEC_EXCERPT_MAX
      ? `${text.slice(0, MODEL_CONTEXT_SPEC_EXCERPT_MAX)}…`
      : text;
  }
  if (spec === undefined || spec === null) return "";
  try {
    const raw = JSON.stringify(spec);
    return raw.length > MODEL_CONTEXT_SPEC_EXCERPT_MAX
      ? `${raw.slice(0, MODEL_CONTEXT_SPEC_EXCERPT_MAX)}…`
      : raw;
  } catch {
    return "";
  }
}

/** 构造图表重试的隐藏上下文；用户只会看到“重试图表《…》”语义消息。 */
export function buildChartRetryContext(input: {
  chartId?: string;
  title?: string;
  error: string;
  spec?: unknown;
  raw?: string;
}): ModelContextItem {
  const title = (input.title || "").trim().slice(0, 80);
  return {
    kind: MODEL_CONTEXT_KIND.CHART_RETRY,
    title,
    payload: {
      chart_id: input.chartId || "",
      title,
      error: input.error.slice(0, 1000),
      spec_excerpt: specExcerpt(input.spec ?? input.raw),
    },
  };
}
