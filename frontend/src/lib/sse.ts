import { apiErrorText, notifyUnauthorized } from "./http";
import type { Citation } from "./chat";
import type { ActivityTool } from "./activity";
import type { ModelContextItem } from "./modelContext";
import type { ToolData } from "./tools";

export type SSEEvent = { event: string; data: string; id?: string };

/** 带上 HTTP 状态码的错误：页面要区分 403 配额用尽与其它失败。 */
export class HttpError extends Error {
  status: number;

  constructor(status: number, body: string) {
    super(apiErrorText(parseBody(body), status));
    this.status = status;
  }
}

/** 错误体未必是 JSON，解不出就当没有 detail，交给状态码兑底。 */
function parseBody(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

export async function* parseSSE(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<SSEEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // 只规范化完整 CRLF；孤立 \r 可能是被切开的 CRLF
      buffer = buffer.replace(/\r\n/g, "\n");

      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const evt = parseBlock(raw);
        if (evt) yield evt;
      }
    }
    buffer += decoder.decode();
    buffer = buffer.replace(/\r\n|\r/g, "\n");
    if (buffer.trim()) {
      const evt = parseBlock(buffer);
      if (evt) yield evt;
    }
  } finally {
    reader.releaseLock();
  }
}

function parseBlock(raw: string): SSEEvent | null {
  let event = "message";
  let id: string | undefined;
  const dataLines: string[] = [];

  for (const line of raw.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") dataLines.push(value);
    else if (field === "id") id = value;
  }

  if (dataLines.length === 0) return null;
  return { event, data: dataLines.join("\n"), id };
}

/** 游客免费轮次用完：后端 403，且 detail 里提示注册。 */
export function isQuotaError(err: unknown): boolean {
  return err instanceof HttpError && err.status === 403 && err.message.includes("注册");
}

export type ChatEvent =
  | { type: "queue"; position: number }
  | { type: "meta"; runId: string; turnNo?: number; model?: string; conversationId?: string }
  | { type: "activity"; state: string; text: string; step?: number; maxSteps?: number; tool?: ActivityTool | null }
  | { type: "token"; delta: string }
  | { type: "tool_call"; id: string; name: string; arguments: string }
  | { type: "tool_result"; id: string; name: string; ok: boolean; summary?: string; detail?: ToolData }
  | { type: "citation"; items: Citation[] }
  | { type: "done"; usage?: unknown }
  | { type: "cancelled"; runId?: string }
  | { type: "error"; code?: string; message: string };

export async function* streamChat(
  body: {
    message: string;
    conversation_id?: string;
    skill_ids?: string[];
    attachment_ids?: string[];
    knowledge_refs?: { page_id: string; version_id?: string; mode?: string }[];
    /** 界面回传的隐藏上下文：不进入用户可见消息，但会进入模型上下文与上下文洞察 */
    model_context?: ModelContextItem[];
  },
  opts: { token?: string; signal?: AbortSignal; url?: string } = {},
): AsyncGenerator<ChatEvent> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

  const res = await fetch(opts.url ?? "/api/chat", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    // 身份放在 HttpOnly Cookie 里，必须带上同源凭据
    credentials: "include",
    signal: opts.signal,
  });

  if (!res.ok) {
    if (res.status === 401) notifyUnauthorized(opts.url ?? "/api/chat");
    const text = await res.text().catch(() => "");
    throw new HttpError(res.status, text);
  }
  if (!res.body) throw new Error("响应没有 body");

  for await (const evt of parseSSE(res.body)) {
    let payload: any = {};
    try {
      payload = evt.data ? JSON.parse(evt.data) : {};
    } catch {
      yield { type: "error", message: `非法事件数据: ${evt.event}` };
      continue;
    }

    switch (evt.event) {
      case "queue":
        yield { type: "queue", position: payload.position ?? 0 };
        break;
      case "meta":
        yield {
          type: "meta",
          runId: payload.run_id,
          turnNo: typeof payload.turn_no === "number" ? payload.turn_no : undefined,
          model: payload.model,
          conversationId: payload.conversation_id,
        };
        break;
      case "activity":
        yield {
          type: "activity",
          state: payload.state ?? "thinking",
          text: payload.text ?? "模型处理中…",
          step: payload.step ?? undefined,
          maxSteps: payload.max_steps ?? payload.maxSteps ?? undefined,
          tool: payload.tool ?? null,
        };
        break;
      case "token":
        yield { type: "token", delta: payload.delta ?? "" };
        break;
      case "tool_call":
        yield {
          type: "tool_call",
          id: payload.id,
          name: payload.name,
          arguments: String(payload.arguments ?? ""),
        };
        break;
      case "tool_result":
        yield {
          type: "tool_result",
          id: payload.id,
          name: payload.name,
          ok: !!payload.ok,
          summary: payload.summary,
          detail: payload.detail as ToolData | undefined,
        };
        break;
      case "citation":
        yield { type: "citation", items: (payload.items ?? []) as Citation[] };
        break;
      case "done":
        yield { type: "done", usage: payload.usage };
        break;
      case "cancelled":
        yield { type: "cancelled", runId: payload.run_id };
        break;
      case "error":
        yield { type: "error", code: payload.code, message: payload.message ?? "unknown" };
        break;
      default:
        break;
    }
  }
}
