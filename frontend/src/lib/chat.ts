/** 会话相关的类型与请求封装。 */

import { apiRequest, notifyUnauthorized, responseErrorText } from "./http";

/** 单条用户消息最大字符数，与后端 ChatRequest 校验保持一致 */
export const MAX_MESSAGE_CHARS = 1000;
import type { FileRef } from "./files";
import { normalizeFileRef } from "./files";
import type { ToolData } from "./tools";

export type ToolRun = {
  id: string;
  name: string;
  status: "running" | "ok" | "error";
  summary?: string;
  args?: string; // 调用参数原文（可能是被截断的 JSON）
  data?: ToolData; // 结构化结果：搜索命中的链接与简介
};

export type Citation = {
  id: string;
  kind: "document" | "web" | "memory" | "knowledge_page";
  document_id?: string;
  chunk_id?: string;
  page_id?: string | null;
  version_id?: string | null;
  section_anchor?: string | null;
  scope?: string;
  filename?: string;
  page?: number | null;
  heading_path?: string;
  snippet?: string;
  url?: string;
  valid: boolean;
};

export type MessagePart =
  | { type: "text"; text: string }
  | { type: "file"; file: FileRef };

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  parts?: MessagePart[];
  tools?: ToolRun[]; // 本轮的工具痕迹（仅界面上用，不下发给模型）
  citations?: Citation[]; // 最终回答的引用快照
  /** 本轮 @ 引用的个人知识页（仅界面展示，历史回放可缺省） */
  knowledge?: { page_id: string; title: string }[];
  /** 所属运行 ID 与轮次号：供轮次锚点和时间线联动定位 */
  runId?: string;
  turnNo?: number;
  /** 消息创建时间（ISO 字符串），用于用户气泡下方时间展示 */
  createdAt?: string;
};

/** 从工具结果里提取文件引用；旧数据只有 artifacts 时也能兼容。 */
export function toolFiles(data?: ToolData | null): FileRef[] {
  const raw = data?.files?.length ? data.files : data?.artifacts ?? [];
  const out: FileRef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(normalizeFileRef(item));
  }
  return out;
}

export function appendTextPart(message: ChatMessage, text: string, separator = ""): ChatMessage {
  if (!text) return message;
  const parts = [...(message.parts ?? [])];
  const last = parts[parts.length - 1];
  if (last?.type === "text") {
    parts[parts.length - 1] = { ...last, text: last.text + separator + text };
  } else {
    parts.push({ type: "text", text });
  }
  return {
    ...message,
    content: message.content ? `${message.content}${separator}${text}` : text,
    parts,
  };
}

export function appendFileParts(message: ChatMessage, files: FileRef[]): ChatMessage {
  if (files.length === 0) return message;
  const parts = [...(message.parts ?? [])];
  let changed = false;
  for (const raw of files) {
    const file = normalizeFileRef(raw);
    const index = parts.findIndex((part) => part.type === "file" && part.file.id === file.id);
    if (index >= 0) {
      parts[index] = { type: "file", file };
    } else {
      parts.push({ type: "file", file });
    }
    changed = true;
  }
  return changed ? { ...message, parts } : message;
}

/** 新会话空态推荐问题：后端按记忆/最近活动/知识库生成，否则回退系统能力。 */
export async function fetchChatSuggestions(): Promise<{ suggestions: string[]; source: string }> {
  const res = await fetch("/api/suggestions", { credentials: "include" });
  if (res.status === 401) notifyUnauthorized("/api/suggestions");
  if (!res.ok) throw new Error(`加载推荐问题失败：${await responseErrorText(res)}`);
  const data = (await res.json()) as { suggestions?: string[]; source?: string };
  return { suggestions: data.suggestions ?? [], source: data.source ?? "default" };
}

/** 侧栏一条会话。后端字段是 snake_case，这里统一转成前端习惯的驼峰。 */
export type Conversation = {
  id: string;
  title: string;
  updatedAt: string;
};

type ConversationRow = {
  conversation_id: string;
  title: string;
  updated_at: string;
};

type MessageRow = {
  role: "user" | "assistant" | "tool";
  content: string;
  created_at: string;
  run_id?: string | null;
  turn_no?: number | null;
  tool_call_id?: string | null;
  summary?: string | null;
  tool_ok?: boolean | null; // 审计表里的成败；老数据没有这一项
  tool_data?: ToolData | null; // 结构化结果（搜索结果列表等）
  files?: FileRef[] | null; // 旧消息正文中引用的 workspace 文件
  tool_calls?: { id: string; name: string; arguments: string }[] | null;
  citations?: Citation[] | null; // 最终 assistant 行的引用快照
};

/** 近 days 天内有过活动的会话，按活跃时间倒序（后端已排好）。 */
export async function fetchConversations(days = 20): Promise<Conversation[]> {
  const res = await fetch(`/api/conversations?days=${days}`, {
    credentials: "include",
  });
  if (res.status === 401) notifyUnauthorized("/api/conversations");
  if (!res.ok) throw new Error(`加载会话列表失败：${await responseErrorText(res)}`);
  const rows: ConversationRow[] = await res.json();
  return rows.map((r) => ({
    id: r.conversation_id,
    title: r.title,
    updatedAt: r.updated_at,
  }));
}

/**
 * 后端存的是「协议原样」：assistant(带 tool_calls) + tool 行交替出现。
 * 折叠规则：一轮一个气泡，assistant 文本拼接，tool 行并进 tools。
 */
function foldRows(rows: MessageRow[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const row of rows) {
    if (row.role === "user") {
      let user: ChatMessage = { role: "user", content: "", parts: [] };
      if (row.content) user = appendTextPart(user, row.content);
      if (row.files?.length) user = appendFileParts(user, row.files);
      if (row.run_id) user.runId = row.run_id;
      if (row.turn_no != null) user.turnNo = row.turn_no;
      if (row.created_at) user.createdAt = row.created_at;
      out.push(user);
      continue;
    }
    const tail = out[out.length - 1];
    let current: ChatMessage =
      tail && tail.role === "assistant"
        ? tail
        : { role: "assistant", content: "", parts: [], tools: [] };
    if (current !== tail) out.push(current);

    if (row.role === "assistant") {
      if (row.content) {
        current = appendTextPart(current, row.content, current.content ? "\n\n" : "");
      }
      if (row.citations?.length) current.citations = row.citations;
      if (row.files?.length) current = appendFileParts(current, row.files);
      for (const c of row.tool_calls ?? []) {
        current.tools = [
          ...(current.tools ?? []),
          { id: c.id, name: c.name, status: "running", args: c.arguments },
        ];
      }
      if (row.run_id) current.runId = row.run_id;
      if (row.turn_no != null) current.turnNo = row.turn_no;
    } else {
      // 成败优先看审计表（tool_ok），没有则退回结果文案判断
      const ok = row.tool_ok ?? !/失败|超时|不允许|未完成/.test(row.summary ?? "");
      current.tools = (current.tools ?? []).map((t) =>
        t.id === row.tool_call_id
          ? { ...t, status: ok ? "ok" : "error", summary: row.summary || undefined, data: row.tool_data ?? undefined }
          : t,
      );
      const files = toolFiles(row.tool_data);
      if (files.length) current = appendFileParts(current, files);
    }
    out[out.length - 1] = current;
  }
  return out;
}

/** 某个会话的全部消息（按时间正序）。无权或不存在时后端返回 404。 */
export async function fetchMessages(conversationId: string): Promise<ChatMessage[]> {
  const res = await fetch(`/api/conversations/${conversationId}/messages?limit=1000`, {
    credentials: "include",
  });
  if (res.status === 401) notifyUnauthorized(`/api/conversations/${conversationId}/messages`);
  if (res.status === 404) throw new Error("会话不存在或无权访问");
  if (!res.ok) throw new Error(`加载历史消息失败：${await responseErrorText(res)}`);
  const rows: MessageRow[] = await res.json();
  return foldRows(rows);
}

/** 通知后端停止正在执行的运行；已结束会被 409 拒绝，停止场景可忽略。 */
export async function cancelRun(runId: string): Promise<void> {
  await apiRequest(`/api/runs/${runId}/cancel`, { method: "POST" });
}

/** 删除会话及其消息、上下文快照、附件与工作区文件。 */
export async function deleteConversation(conversationId: string): Promise<void> {
  await apiRequest(`/api/conversations/${encodeURIComponent(conversationId)}`, {
    method: "DELETE",
  });
}

/** 侧栏显示用的简短时间：今天显示时分，更早显示月-日。 */
export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  if (sameDay) {
    return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  }
  return `${date.getMonth() + 1}-${date.getDate()}`;
}