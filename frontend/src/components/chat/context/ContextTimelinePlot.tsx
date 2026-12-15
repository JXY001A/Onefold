import { useEffect, useRef, useState } from "react";
import { segmentColor, tokenLabel } from "../../../lib/contextInsight";
import { timelineSegments, type ContextMode, type TimelinePoint } from "../../../lib/contextTimeline";
import ContextTimelineTooltip from "./ContextTimelineTooltip";

type Props = {
  points: TimelinePoint[];
  max: number;
  mode: ContextMode;
  currentRunId: string | null;
  onRun: (id: string) => void;
};

type Hovered = { point: TimelinePoint; x: number; y: number; below: boolean };

// 给柱顶数值标签留出空间，避免最高柱顶到容器上缘
const MAX_BAR_RATIO = 0.72;

/** 固定柱宽的可横向滚动堆叠柱状图；hover/focus 在绘图区上方或下方展示明细。 */
export default function ContextTimelinePlot({ points, max, mode, currentRunId, onRun }: Props) {
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((ratio) => tokenLabel(Math.round(max * ratio)));

  useEffect(() => {
    const scroller = scrollRef.current;
    const active = activeRef.current;
    if (!scroller || !active) return;
    const view = scroller.getBoundingClientRect();
    const bar = active.getBoundingClientRect();
    const delta = bar.left + bar.width / 2 - (view.left + view.width / 2);
    if (Math.abs(delta) > 4) {
      scroller.scrollTo({ left: scroller.scrollLeft + delta, behavior: "smooth" });
    }
  }, [currentRunId, points.length]);

  const showHover = (point: TimelinePoint, target: HTMLButtonElement) => {
    const area = areaRef.current?.getBoundingClientRect();
    if (!area) return;
    const rect = target.getBoundingClientRect();
    const x = Math.min(Math.max(rect.left - area.left + rect.width / 2, 88), Math.max(88, area.width - 88));
    const below = rect.top - area.top < 112;
    setHovered({
      point,
      x,
      y: below ? rect.bottom - area.top + 6 : Math.max(8, rect.top - area.top - 6),
      below,
    });
  };

  return (
    <div ref={areaRef} className="relative flex gap-gutter-sm">
      <div
        key={mode}
        className="flex h-context-plot w-10 shrink-0 animate-context-fade-in flex-col justify-between pb-6 text-right font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline"
      >
        {ticks.map((tick, index) => <span key={index}>{tick}</span>)}
      </div>
      <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto pb-1" onScroll={() => setHovered(null)}>
        <div className="relative flex w-max gap-px">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-6 h-px bg-light-outline-variant dark:bg-dark-outline-variant"
          />
          {points.map((point) => {
            const segments = timelineSegments(point.displayCategories);
            const total = segments.reduce((sum, item) => sum + item.tokens, 0);
            const height = Math.max(2, (point.displayTokens / max) * MAX_BAR_RATIO * 100);
            const active = point.run_id === currentRunId;
            return (
              <button
                key={point.run_id}
                ref={active ? activeRef : undefined}
                type="button"
                aria-label={`第 ${point.turn_no} 轮，${mode === "total" ? "累计" : "增量"} ${tokenLabel(point.displayTokens)}`}
                aria-pressed={active}
                onClick={() => onRun(point.run_id)}
                onMouseEnter={(event) => showHover(point, event.currentTarget)}
                onMouseLeave={() => setHovered(null)}
                onFocus={(event) => showHover(point, event.currentTarget)}
                onBlur={() => setHovered(null)}
                className={`group relative flex h-context-plot w-context-col shrink-0 flex-col items-center rounded-sm outline-none transition-[background-color,box-shadow] duration-tab-pill ease-material ${
                  active ? "bg-light-primary/10 dark:bg-dark-primary/15" : "hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
                }`}
              >
                <div className="relative flex min-h-0 w-full flex-1 items-end justify-center pb-1">
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-mono-xs tabular-nums transition-[bottom,opacity] duration-bar ease-material ${
                      active
                        ? "font-semibold text-light-on-surface dark:text-dark-on-surface"
                        : "text-light-on-surface-variant opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 dark:text-dark-on-surface-variant"
                    }`}
                    style={{ bottom: `calc(${height}% + 2px)` }}
                  >
                    {tokenLabel(point.displayTokens)}
                  </span>
                  <div
                    className={`flex w-context-bar flex-col-reverse overflow-hidden rounded-t-bar transition-[height,box-shadow] duration-bar ease-material ${
                      active
                        ? "shadow-context-active"
                        : "group-hover:ring-2 group-hover:ring-light-on-surface/30 group-focus-visible:ring-2 group-focus-visible:ring-light-primary dark:group-hover:ring-dark-on-surface/30 dark:group-focus-visible:ring-dark-primary"
                    }`}
                    style={{ height: `${height}%` }}
                  >
                    {total <= 0 ? (
                      <span className="h-full w-full bg-light-surface-container-high dark:bg-dark-surface-container-high" />
                    ) : (
                      segments.map((segment) => (
                        <span
                          key={segment.key}
                          className={`${segmentColor(segment.key)} transition-[height,opacity,background-color] duration-bar ease-material`}
                          style={{
                            height: `${(segment.tokens / total) * 100}%`,
                            opacity: segment.tokens > 0 ? 1 : 0,
                          }}
                        />
                      ))
                    )}
                  </div>
                </div>
                <span className="flex h-6 items-center justify-center">
                  <span
                    className={`rounded-sm px-0.5 py-0.5 font-label text-label-xs tabular-nums ${
                      active
                        ? "bg-light-context-tick font-semibold text-white ring-1 ring-inset ring-light-primary dark:bg-dark-context-tick dark:text-dark-on-surface dark:ring-dark-primary"
                        : "bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant"
                    }`}
                  >
                    {point.turn_no}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {hovered && (
        <ContextTimelineTooltip
          point={hovered.point}
          mode={mode}
          x={hovered.x}
          y={hovered.y}
          below={hovered.below}
        />
      )}
    </div>
  );
}
