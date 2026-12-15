/** 上下文洞察的纯函数与分类色；组件只负责渲染。 */
import type { ContextItem, ContextItemDetail } from "./context";
import type { TimelineSegmentKey } from "./contextTimeline";

// 12 色循环：已知分类稳定取色，未知分类按 key 哈希后循环使用
const LIGHT_TONES = [
  "bg-light-context-1", "bg-light-context-2", "bg-light-context-3", "bg-light-context-4",
  "bg-light-context-5", "bg-light-context-6", "bg-light-context-7", "bg-light-context-8",
  "bg-light-context-9", "bg-light-context-10", "bg-light-context-11", "bg-light-context-12",
];
const DARK_TONES = [
  "dark:bg-dark-context-1", "dark:bg-dark-context-2", "dark:bg-dark-context-3", "dark:bg-dark-context-4",
  "dark:bg-dark-context-5", "dark:bg-dark-context-6", "dark:bg-dark-context-7", "dark:bg-dark-context-8",
  "dark:bg-dark-context-9", "dark:bg-dark-context-10", "dark:bg-dark-context-11", "dark:bg-dark-context-12",
];

const TONE_BY_KEY: Record<string, number> = {
  system: 1,
  tools: 2,
  user_messages: 3,
  assistant_messages: 4,
  tool_results: 5,
  rag: 6,
  skill: 7,
  memory: 8,
  conversation_summary: 9,
  status: 10,
  history: 11,
  current_query: 3,
  overhead: 12,
};

function toneIndex(key: string): number {
  const known = TONE_BY_KEY[key];
  if (known) return known - 1;
  let hash = 0;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 31 + key.charCodeAt(index)) >>> 0;
  }
  return hash % LIGHT_TONES.length;
}

export function categoryColor(key: string): string {
  const index = toneIndex(key);
  return `${LIGHT_TONES[index]} ${DARK_TONES[index]}`;
}

export function categoryDot(key: string): string {
  return categoryColor(key);
}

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


/** 时间线四段使用与分类一致的颜色 token，常驻注入用独立 slate token。 */
export function segmentColor(key: TimelineSegmentKey): string {
  if (key === "user") return categoryColor("user_messages");
  if (key === "assistant") return categoryColor("assistant_messages");
  if (key === "tool") return categoryColor("tool_results");
  return "bg-light-context-standing dark:bg-dark-context-standing";
}

export function contextItemBodyText(
  item: ContextItem,
  detail?: ContextItemDetail | null,
): string {
  const content = detail?.content || item.content || item.preview || "";
  if (item.type === "tool_result") {
    const blocks: string[] = [];
    if (detail && !detail.source_alive) blocks.push("[来源已删除，仅显示快照预览]");
    const args = formatJson(item.tool_args);
    if (args) blocks.push(`调用参数:\n${args}`);
    blocks.push(`结果:\n${content}`);
    return blocks.join("\n\n");
  }
  if (item.type === "tool") return formatJson(content);
  return content;
}
