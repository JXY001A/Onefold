/** 上下文洞察的纯函数与分类色；组件只负责渲染。 */

export const CATEGORY_COLOR: Record<string, string> = {
  system: "bg-light-context-1 dark:bg-dark-context-1",
  tools: "bg-light-context-2 dark:bg-dark-context-2",
  history: "bg-light-context-3 dark:bg-dark-context-3",
  memory: "bg-light-context-4 dark:bg-dark-context-4",
  rag: "bg-light-context-5 dark:bg-dark-context-5",
  skill: "bg-light-context-6 dark:bg-dark-context-6",
  status: "bg-light-outline dark:bg-dark-outline",
  current_query: "bg-light-context-2 dark:bg-dark-context-2",
  tool_results: "bg-light-context-5 dark:bg-dark-context-5",
  assistant_messages: "bg-light-context-3 dark:bg-dark-context-3",
  user_messages: "bg-light-context-2 dark:bg-dark-context-2",
  conversation_summary: "bg-light-outline dark:bg-dark-outline",
  overhead: "bg-light-surface-container-highest dark:bg-dark-surface-container-highest",
};

export const CATEGORY_DOT: Record<string, string> = {
  system: "bg-light-context-1 dark:bg-dark-context-1",
  tools: "bg-light-context-2 dark:bg-dark-context-2",
  history: "bg-light-context-3 dark:bg-dark-context-3",
  memory: "bg-light-context-4 dark:bg-dark-context-4",
  rag: "bg-light-context-5 dark:bg-dark-context-5",
  skill: "bg-light-context-6 dark:bg-dark-context-6",
  status: "bg-light-outline dark:bg-dark-outline",
  current_query: "bg-light-context-2 dark:bg-dark-context-2",
  tool_results: "bg-light-context-5 dark:bg-dark-context-5",
  assistant_messages: "bg-light-context-3 dark:bg-dark-context-3",
  user_messages: "bg-light-context-2 dark:bg-dark-context-2",
  conversation_summary: "bg-light-outline dark:bg-dark-outline",
  overhead: "bg-light-outline-variant dark:bg-dark-outline-variant",
};

export function tokenLabel(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}

export function cachePercent(hit: number | null, miss: number | null): number | null {
  const total = (hit ?? 0) + (miss ?? 0);
  if (total <= 0) return null;
  return Math.round(((hit ?? 0) / total) * 100);
}

export function precisionLabel(precision: string): string {
  if (precision === "exact") return "精确";
  if (precision === "ref") return "回源";
  return "预览";
}

/** 工具参数按 JSON 缩进展示；截断或非 JSON 时原样返回。 */
export function formatJson(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function durationLabel(ms: number | null | undefined): string {
  if (ms == null) return "未记录";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}
