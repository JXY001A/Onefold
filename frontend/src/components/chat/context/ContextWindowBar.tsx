import { useRef, useState, type FocusEvent, type MouseEvent } from "react";
import { categoryColor, tokenLabel } from "../../../lib/contextInsight";
import SelectableRow from "../../ui/selectable-row";
import ContextCompositionTooltip from "./ContextCompositionTooltip";

type BarCategory = { key: string; label: string; tokens: number };

type Props = {
  categories: BarCategory[];
  usedPct: number;
  usedTokens: string;
  usedLabel: string;
  remaining: number;
  zoomed: boolean;
  onToggle: () => void;
};

const TOOLTIP_MAX = 260;

/** 上下文窗口占比条：默认按窗口占比、可放大看内部构成；悬停/聚焦展示分类占比。 */
export default function ContextWindowBar({
  categories,
  usedPct,
  usedTokens,
  usedLabel,
  remaining,
  zoomed,
  onToggle,
}: Props) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [tooltip, setTooltip] = useState<{ left: number; key: string | null } | null>(null);

  const tooltipLeft = (clientX: number) => {
    const rect = rowRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const max = Math.max(0, rect.width - TOOLTIP_MAX);
    return Math.min(Math.max(clientX - rect.left - TOOLTIP_MAX / 2, 0), max);
  };

  const keyAt = (target: EventTarget | null) =>
    target instanceof HTMLElement
      ? target.closest("[data-context-key]")?.getAttribute("data-context-key") ?? null
      : null;

  const openAt = (event: MouseEvent) => {
    setTooltip({ left: tooltipLeft(event.clientX), key: keyAt(event.target) });
  };

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const rect = rowRef.current?.getBoundingClientRect();
    const target = event.target as HTMLElement;
    const targetRect = target.getBoundingClientRect();
    if (!rect || !targetRect.width) return;
    const center = targetRect.left + targetRect.width / 2;
    setTooltip({ left: tooltipLeft(center), key: null });
  };

  return (
    <div
      ref={rowRef}
      className="relative flex items-center gap-gutter-sm"
      onMouseEnter={(event) => openAt(event)}
      onMouseMove={(event) => setTooltip({ left: tooltipLeft(event.clientX), key: keyAt(event.target) })}
      onMouseLeave={() => setTooltip(null)}
      onFocusCapture={onFocus}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTooltip(null);
      }}
    >
      <span className="w-11 shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">占窗口</span>
      <SelectableRow
        selected={zoomed}
        onSelect={onToggle}
        ariaLabel={`${zoomed ? "收起占比条，回到占窗口比例" : "放大占比条，查看内部构成"}；已用 ${usedLabel}，${usedTokens}`}
        className={`relative h-3.5 min-w-0 flex-1 overflow-hidden rounded-full border border-transparent bg-light-surface-container-high transition-all duration-state-change hover:border-light-primary/40 dark:bg-dark-outline-variant dark:hover:border-dark-primary/50 ${zoomed ? "h-5" : ""}`}
      >
        {[25, 50, 75].map((position) => (
          <span
            key={position}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-px bg-light-outline-variant dark:bg-dark-surface-container-high"
            style={{ left: `${position}%` }}
          />
        ))}
        <span
          className="absolute inset-y-0 left-0 flex gap-px overflow-hidden rounded-full transition-[width] duration-300"
          style={{ width: zoomed ? "100%" : `${Math.max(usedPct, 1)}%`, minWidth: zoomed ? 0 : 8 }}
        >
          {categories.map((item) => (
            <span
              key={item.key}
              aria-hidden="true"
              data-context-key={item.key}
              className={`${categoryColor(item.key)} cursor-pointer`}
              style={{ flex: `${item.tokens} 0 0` }}
            />
          ))}
        </span>
      </SelectableRow>
      <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {zoomed ? "占已用 " : "剩余 "}
        <b className="font-semibold text-light-on-surface dark:text-dark-on-surface">
          {zoomed ? "100%" : tokenLabel(remaining)}
        </b>
      </span>

      {tooltip && (
        <ContextCompositionTooltip
          categories={categories}
          hoveredKey={tooltip.key}
          usedTokens={usedTokens}
          usedPctLabel={usedLabel}
          left={tooltip.left}
        />
      )}
    </div>
  );
}
