import { categoryColor, tokenLabel } from "../../../lib/contextInsight";

type BarCategory = { key: string; label: string; tokens: number };

type Props = {
  categories: BarCategory[];
  hoveredKey: string | null;
  usedTokens: string;
  usedPctLabel: string;
  left: number;
};

/** 占比条悬停浮层：已用构成、各项 token 与占比，当前悬停分段高亮。 */
export default function ContextCompositionTooltip({
  categories,
  hoveredKey,
  usedTokens,
  usedPctLabel,
  left,
}: Props) {
  const total = categories.reduce((sum, item) => sum + item.tokens, 0);
  const ordered = [...categories].sort((a, b) => b.tokens - a.tokens);
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute top-full z-30 mt-gutter-sm w-max min-w-[220px] max-w-[260px] animate-context-fade-in rounded-md border border-light-outline-variant bg-light-surface p-gutter-sm shadow-lg dark:border-dark-outline-variant dark:bg-dark-surface-container"
      style={{ left }}
    >
      <div className="flex items-baseline justify-between gap-gutter-md border-b border-light-outline-variant pb-1 dark:border-dark-outline-variant">
        <span className="font-label text-label-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
          已用 {usedTokens}
        </span>
        <span className="font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
          占窗口 {usedPctLabel}
        </span>
      </div>
      <div className="mt-1 flex flex-col gap-0.5">
        {ordered.map((item) => {
          const pct = total > 0 ? ((item.tokens / total) * 100).toFixed(1) : "0.0";
          const active = item.key === hoveredKey;
          return (
            <div
              key={item.key}
              className={`flex items-center gap-1.5 rounded-sm px-1 py-0.5 font-label text-label-sm transition-colors duration-state-change ${
                active
                  ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
              }`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-sm ${categoryColor(item.key)}`} />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
                {tokenLabel(item.tokens)}
              </span>
              <span className="w-11 shrink-0 text-right font-mono text-mono-sm tabular-nums text-light-on-surface dark:text-dark-on-surface">
                {pct}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
