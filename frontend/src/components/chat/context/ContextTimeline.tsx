import { useEffect, useRef, useState } from "react";
import type { ContextRun } from "../../../lib/context";
import { categoryColor, tokenLabel } from "../../../lib/contextInsight";
import { timelinePoints, type ContextMode, type TimelinePoint } from "../../../lib/contextTimeline";
import Chip from "../../ui/chip";
import ContextTimelineTooltip from "./ContextTimelineTooltip";

type Props = {
  runs: ContextRun[];
  currentRunId: string | null;
  mode: ContextMode;
  onMode: (mode: ContextMode) => void;
  onRun: (id: string) => void;
};


/** 轮次时间线：全量 / 增量，柱内按上下文类型堆叠，hover 在右侧读数。 */
export default function ContextTimeline({ runs, currentRunId, mode, onMode, onRun }: Props) {
  const [hovered, setHovered] = useState<{ point: TimelinePoint; x: number; y: number; side: "left" | "right" } | null>(null);
  const hoveredRunId = hovered?.point.run_id ?? null;
  const areaRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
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
  }, [currentRunId, runs.length]);
  if (runs.length === 0) return null;
  const points = timelinePoints(runs, mode);
  const max = Math.max(...points.map((point) => point.displayTokens), 1);
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((ratio) => tokenLabel(Math.round(max * ratio)));
  const showHover = (point: TimelinePoint, target: HTMLButtonElement) => {
    const area = areaRef.current?.getBoundingClientRect();
    if (!area) return;
    const rect = target.getBoundingClientRect();
    const right = rect.right - area.left + 8;
    const side = right + 220 > area.width ? "left" : "right";
    setHovered({
      point,
      x: side === "right" ? right : rect.left - area.left - 8,
      y: rect.top - area.top + rect.height / 2,
      side,
    });
  };
  return (
    <section className="flex flex-col gap-gutter-sm">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">轮次时间线</span>
        <div className="flex items-center gap-1">
          <Chip active={mode === "total"} onClick={() => onMode("total")}>全量</Chip>
          <Chip active={mode === "delta"} onClick={() => onMode("delta")}>增量</Chip>
          <span className="ml-1 font-label text-label-sm text-light-outline dark:text-dark-outline">点柱子切换</span>
        </div>
      </div>
      <div ref={areaRef} className="relative flex gap-2">
        <div className="flex h-48 w-10 shrink-0 flex-col justify-between text-right font-mono text-mono-sm text-light-outline dark:text-dark-outline">
          {ticks.map((tick, index) => <span key={index}>{tick}</span>)}
        </div>
        <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto pb-1" onScroll={() => setHovered(null)}>
          <div className="flex h-48 w-max items-end gap-2 border-b border-light-outline-variant dark:border-dark-outline-variant">
            {points.map((point) => {
              const height = Math.max(2, (point.displayTokens / max) * 100);
              const categoryTotal = point.displayCategories.reduce((sum, item) => sum + item.tokens, 0);
              const active = point.run_id === currentRunId;
              return (
                <div key={point.run_id} className="flex h-full w-12 shrink-0 items-end">
                  <button
                    ref={active ? activeRef : undefined}
                    type="button"
                    aria-label={`第 ${point.turn_no} 轮，${tokenLabel(point.displayTokens)} tokens`}
                    aria-pressed={active}
                    onClick={() => onRun(point.run_id)}
                    onMouseEnter={(event) => showHover(point, event.currentTarget)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={(event) => showHover(point, event.currentTarget)}
                    onBlur={() => setHovered(null)}
                    className={`mx-auto flex w-6 flex-col-reverse overflow-hidden rounded-sm border-2 transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary ${
                      active
                        ? `border-light-on-surface dark:border-dark-on-surface ${
                            hoveredRunId === point.run_id ? "border-dashed" : ""
                          }`
                        : hoveredRunId === point.run_id
                          ? "border-dashed border-light-primary dark:border-dark-primary"
                          : "border-light-outline-variant dark:border-dark-outline-variant"
                    }`}
                    style={{ height: `${height}%` }}
                  >
                    {categoryTotal <= 0 ? (
                      <span className="h-full w-full bg-light-surface-container-high dark:bg-dark-surface-container-high" />
                    ) : (
                      point.displayCategories.map((category) => (
                        <span
                          key={category.key}
                          className={categoryColor(category.key)}
                          style={{ height: `${(category.tokens / categoryTotal) * 100}%` }}
                        />
                      ))
                    )}
                  </button>
                </div>
              );
            })}
          </div>
          <div className="flex w-max gap-2 pt-1">
            {points.map((point) => (
              <div key={point.run_id} className="flex w-12 justify-center">
                <span className="whitespace-nowrap rounded-[2px] bg-light-surface-container-high px-1 py-0.5 text-center font-label text-label-sm text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
                  第 {point.turn_no} 轮
                </span>
              </div>
            ))}
          </div>
        </div>
        {hovered && <ContextTimelineTooltip {...hovered} mode={mode} />}
      </div>
    </section>
  );
}
