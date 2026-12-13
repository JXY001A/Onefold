import type { ContextCategory, ContextRun, ContextRunCategory } from "./context";

export type ContextMode = "total" | "delta";

export type TimelinePoint = ContextRun & {
  displayTokens: number;
  displayCategories: ContextRunCategory[];
};

/** 全量取该轮最终上下文，增量取与上一轮的差值。 */
export function timelinePoints(runs: ContextRun[], mode: ContextMode): TimelinePoint[] {
  const ordered = [...runs].reverse();
  let previousTokens = 0;
  let previous: Record<string, number> = {};
  return ordered.map((run) => {
    const current = Object.fromEntries(
      run.categories.map((category) => [category.key, category.tokens]),
    );
    const deltaTokens = Math.max(0, run.context_tokens - previousTokens);
    const deltaCategories = run.categories
      .map((category) => ({
        ...category,
        tokens: Math.max(0, category.tokens - (previous[category.key] ?? 0)),
      }))
      .filter((category) => category.tokens > 0);
    const point: TimelinePoint = {
      ...run,
      displayTokens: mode === "total" ? run.context_tokens : deltaTokens,
      displayCategories: mode === "total" ? run.categories : deltaCategories,
    };
    previousTokens = run.context_tokens;
    previous = current;
    return point;
  });
}

/** 从对话开始累计到所选轮次的上下文，用于“当前上下文”占用。 */
export function cumulativeContext(
  runs: ContextRun[],
  turnNo: number,
): { tokens: number; categories: ContextRunCategory[] } {
  const totals = new Map<string, ContextRunCategory>();
  let tokens = 0;
  for (const run of [...runs].reverse()) {
    if (run.turn_no > turnNo) continue;
    tokens += run.context_tokens;
    for (const category of run.categories) {
      const current = totals.get(category.key);
      if (current) current.tokens += category.tokens;
      else totals.set(category.key, { ...category });
    }
  }
  return { tokens, categories: [...totals.values()] };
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
      return category;
    })
    .filter((category) => category.items.length > 0);
}
