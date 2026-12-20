import { useEffect, useRef, useState } from "react";
import type { ContextCompressionEvent } from "../../../lib/context";
import { segmentColor, tokenLabel } from "../../../lib/contextInsight";
import { timelineSegments, type ContextMode, type TimelinePoint } from "../../../lib/contextTimeline";
import Icon from "../../ui/Icon";
import Tooltip from "../../ui/tooltip";
import ContextTimelineTooltip from "./ContextTimelineTooltip";

type Props = {
  points: TimelinePoint[];
  compressions?: ContextCompressionEvent[];
  max: number;
  mode: ContextMode;
  currentRunId: string | null;
  onRun: (id: string) => void;
};

type Hovered = { point: TimelinePoint; x: number; y: number; below: boolean };

// 控制最高柱高度，避免顶到容器上缘并保留顶部呼吸空间
const MAX_BAR_RATIO = 0.72;

/** 固定柱宽的可横向滚动堆叠柱状图；hover/focus 在绘图区上方或下方展示明细。 */
export default function ContextTimelinePlot({ points, compressions = [], max, mode, currentRunId, onRun }: Props) {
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
          {/* 压缩竖线：标记被压缩的轮次区间，提示原文不再进入窗口统计 */}
          {compressions.map((item) => {
            const boundaryIndex = points.findIndex((point) => point.turn_no === item.to_turn_no);
            if (boundaryIndex < 0) return null;
            const left = boundaryIndex * 19 + 18.5;
            const label = `压缩 ${item.compression_no ?? ""}`.trim();
            const hint = `${label}：第 ${item.from_turn_no}–${item.to_turn_no} 轮原文已压缩，不再进入上下文窗口统计；摘要计入窗口${
              item.pending ? "（下一轮生效）" : ""
            }`;
            return (
              <div
                key={`${item.summary_id}-${boundaryIndex}`}
                className="pointer-events-none absolute bottom-0 top-0 z-20"
                style={{ left }}
              >
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 top-0 border-l border-dashed border-light-primary/60 dark:border-dark-primary/60"
                />
                <div className="pointer-events-auto absolute left-0 top-0 -translate-x-1/2">
                  <Tooltip content={hint} side="top">
                    <span
                      tabIndex={0}
                      role="button"
                      aria-label={hint}
                      className="inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-light-primary/30 bg-light-primary-container px-1.5 py-0.5 font-label text-[10px] font-semibold text-light-on-primary-container shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-light-primary dark:border-dark-primary/40 dark:bg-dark-primary-container dark:text-dark-on-primary-container dark:focus-visible:outline-dark-primary"
                    >
                      <Icon name="compress" size={10} />
                      {label}
                    </span>
                  </Tooltip>
                </div>
              </div>
            );
          })}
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
                aria-label={`第 ${point.turn_no} 轮，${mode === "total" ? "累计" : "增量"} ${tokenLabel(point.displayTokens)}${
                  point.compressions?.length ? `，含 ${point.compressions.length} 条压缩` : ""
                }`}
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
                {point.compressions?.length ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-0.5 top-0.5 z-10 flex h-4 w-4 items-center justify-center rounded bg-light-primary-container text-light-primary dark:bg-dark-primary-container dark:text-dark-primary"
                  >
                    <Icon name="compress" size={11} />
                  </span>
                ) : null}
                <div className="relative flex min-h-0 w-full flex-1 items-end justify-center pb-1">
                  <div
                    className={`flex w-context-bar flex-col-reverse overflow-hidden rounded-t-bar transition-[height,box-shadow] duration-bar ease-material ${
                      active
                        ? "shadow-context-active dark:shadow-context-active-dark"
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
