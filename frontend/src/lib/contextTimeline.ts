import type { ContextCategory, ContextRun, ContextRunCategory } from "./context";

export type ContextMode = "total" | "delta";

export type TimelinePoint = ContextRun & {
  displayTokens: number;
  displayCategories: ContextRunCategory[];
};

/** 全量 = 从第 1 轮累计到当前轮；增量 = 当前轮新增内容。 */
export function timelinePoints(runs: ContextRun[], mode: ContextMode): TimelinePoint[] {
  const ordered = [...runs].reverse();
  if (mode === "delta") {
    return ordered.map((run) => ({
      ...run,
      displayTokens: run.delta_tokens,
      displayCategories: run.delta_categories,
    }));
  }
  let cumulativeTokens = 0;
  const totals = new Map<string, ContextRunCategory>();
  return ordered.map((run) => {
    cumulativeTokens += run.delta_tokens;
    for (const category of run.delta_categories) {
      const current = totals.get(category.key);
      if (current) current.tokens += category.tokens;
      else totals.set(category.key, { ...category });
    }
    return {
      ...run,
      displayTokens: cumulativeTokens,
      displayCategories: [...totals.values()],
    };
  });
}

/** 分类 token 跟随过滤后的条目重算，避免增量态显示全量合计。 */
function withItems(category: ContextCategory, items: ContextCategory["items"]): ContextCategory {
  return {
    ...category,
    items,
    tokens: items.reduce((sum, item) => sum + (item.tokens ?? 0), 0),
  };
}

/** 右侧只展示当前柱子里的分类；增量只保留本轮新增的 user/assistant。 */
export function visibleCategories(
  categories: ContextCategory[],
  keys: Set<string>,
  mode: ContextMode,
  runId: string | null = null,
): ContextCategory[] {
  return categories
    .filter((category) => keys.has(category.key))
    .map((category) => {
      if (mode === "total") return category;
      if (category.key === "history" || category.key === "conversation_summary") {
        return withItems(category, []);
      }
      if (category.key === "user_messages") {
        return withItems(
          category,
          category.items.filter((item) => String(item.id).startsWith("current_query:")),
        );
      }
      if (category.key === "assistant_messages") {
        return withItems(
          category,
          category.items.filter((item) => String(item.id).startsWith("assistant:")),
        );
      }
      if (category.key === "tool_results" && runId) {
        return withItems(
          category,
          category.items.filter((item) => {
            const sourceRun = String((item.source as { run_id?: string }).run_id || "");
            return !sourceRun || sourceRun === runId;
          }),
        );
      }
      return category;
    })
    .filter((category) => category.items.length > 0);
}

export type TimelineSegmentKey = "user" | "assistant" | "tool" | "standing";

export type TimelineSegment = {
  key: TimelineSegmentKey;
  label: string;
  tokens: number;
};

const SEGMENT_LABELS: Record<TimelineSegmentKey, string> = {
  user: "用户消息",
  assistant: "助手消息",
  tool: "工具结果",
  standing: "常驻注入",
};

/** 时间线四段口径：用户 / 助手 / 工具结果 / 其余常驻注入；轮次总 token 口径不变。 */
export function timelineSegments(categories: ContextRunCategory[]): TimelineSegment[] {
  const totals: Record<TimelineSegmentKey, number> = {
    user: 0,
    assistant: 0,
    tool: 0,
    standing: 0,
  };
  for (const category of categories) {
    if (category.key === "user_messages" || category.key === "current_query") {
      totals.user += category.tokens;
    } else if (category.key === "assistant_messages") {
      totals.assistant += category.tokens;
    } else if (category.key === "tool_results") {
      totals.tool += category.tokens;
    } else {
      totals.standing += category.tokens;
    }
  }
  return (Object.keys(SEGMENT_LABELS) as TimelineSegmentKey[]).map((key) => ({
    key,
    label: SEGMENT_LABELS[key],
    tokens: totals[key],
  }));
}
