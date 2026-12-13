/** 记忆接口：卡片/笔记的读取与增删改，路径与后端 /api/memory 一致。 */

import { apiRequest } from "./http";

export type MemoryItem = {
  id: string;
  kind: "card" | "note";
  category: string | null;
  key: string | null;
  value: unknown;
  text: string;
  confidence: number;
  mention_count: number;
  /** 被检索并实际放入上下文的次数（后端真实统计） */
  usage_count: number;
  last_used_at: string | null;
  pinned: boolean;
  happened_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  /** 提取来源的 run / conversation（后端已返回；记忆中心用于「记忆来源」展示） */
  source_run_id?: string | null;
  source_conversation_id?: string | null;
};

export type MemoryData = {
  enabled: boolean;
  cards: MemoryItem[];
  notes: MemoryItem[];
};

const JSON_HEADERS = { "Content-Type": "application/json" };

export function fetchMemory(): Promise<MemoryData> {
  return apiRequest<MemoryData>("/api/memory");
}

export function setMemoryEnabled(enabled: boolean): Promise<unknown> {
  return apiRequest("/api/memory/settings", {
    method: "PATCH",
    headers: JSON_HEADERS,
    body: JSON.stringify({ enabled }),
  });
}

export function updateMemoryText(id: string, text: string): Promise<unknown> {
  return apiRequest(`/api/memory/${id}`, {
    method: "PATCH",
    headers: JSON_HEADERS,
    body: JSON.stringify({ text }),
  });
}

export function deleteMemory(id: string): Promise<unknown> {
  return apiRequest(`/api/memory/${id}`, { method: "DELETE" });
}

export function clearMemory(): Promise<unknown> {
  return apiRequest("/api/memory", { method: "DELETE" });
}