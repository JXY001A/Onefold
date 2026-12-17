/** 通用消息盒子：REST + SSE 事件。 */

import { apiRequest, notifyUnauthorized } from "./http";
import { parseSSE } from "./sse";

export type InboxItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  payload: {
    conversation_id?: string;
    run_id?: string;
    items?: { id: string; text: string; category?: string; action?: string }[];
    counts?: Record<string, number>;
    memory_ids?: string[];
    [key: string]: unknown;
  };
  read_at: string | null;
  seq: number;
  created_at: string | null;
};

export type InboxPage = {
  items: InboxItem[];
  unread: number;
  next_before: number | null;
};

export function fetchInbox(beforeSeq?: number | null, unreadOnly = false): Promise<InboxPage> {
  const params = new URLSearchParams({ limit: "30" });
  if (beforeSeq) params.set("before_seq", String(beforeSeq));
  if (unreadOnly) params.set("unread", "1");
  return apiRequest<InboxPage>(`/api/inbox?${params.toString()}`);
}

export function fetchUnread(): Promise<{ unread: number }> {
  return apiRequest<{ unread: number }>("/api/inbox/unread");
}

export function markInboxRead(ids: string[]): Promise<{ updated: number }> {
  return apiRequest<{ updated: number }>("/api/inbox/read", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
}

export function markAllInboxRead(): Promise<{ updated: number }> {
  return apiRequest<{ updated: number }>("/api/inbox/read-all", { method: "POST" });
}

export type InboxEvent =
  | { event: "ready"; cursor: number; unread: number }
  | { event: "inbox"; seq: number; message: InboxItem }
  | { event: "resync"; cursor: number }
  | { event: "error"; code?: string; message: string };

export async function* streamInbox(after: number, signal: AbortSignal): AsyncGenerator<InboxEvent> {
  const res = await fetch(`/api/inbox/stream?after=${after}`, {
    credentials: "include",
    signal,
  });
  if (res.status === 401) notifyUnauthorized("/api/inbox/stream");
  if (!res.ok || !res.body) throw new Error(`消息流连接失败（${res.status}）`);
  for await (const evt of parseSSE(res.body)) {
    const data = JSON.parse(evt.data || "{}");
    if (evt.event === "ready") {
      yield { event: "ready", cursor: data.cursor ?? 0, unread: data.unread ?? 0 };
    } else if (evt.event === "inbox") {
      yield { event: "inbox", seq: data.seq, message: data.message };
    } else if (evt.event === "resync") {
      yield { event: "resync", cursor: data.cursor ?? 0 };
    } else if (evt.event === "error") {
      yield { event: "error", code: data.code, message: data.message ?? "消息流错误" };
    }
  }
}
