import { tokenLabel } from "../../../lib/contextInsight";
import type { ContextMode, TimelinePoint } from "../../../lib/contextTimeline";

type Props = {
  point: TimelinePoint;
  mode: ContextMode;
  x: number;
  y: number;
  side: "left" | "right";
};

function timeLabel(ms: number | null): string {
  if (!ms || ms <= 0) return "未记录";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

/** 浮动在柱子右侧（靠近容器边缘时翻到左侧）的轮次摘要。 */
export default function ContextTimelineTooltip({ point, mode, x, y, side }: Props) {
  return (
    <div
      className="pointer-events-none absolute z-20 w-max max-w-[220px] rounded-sm border border-light-outline-variant bg-light-surface p-gutter-sm shadow-lg dark:border-dark-outline-variant dark:bg-dark-surface-container"
      style={{
        left: x,
        top: y,
        transform: `translate(${side === "right" ? "0" : "-100%"}, -50%)`,
      }}
    >
      <div className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
        第 {point.turn_no} 轮 · {point.steps} 步
      </div>
      <div className="mt-1 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {mode === "total" ? "全量" : "增量"} ≈ {tokenLabel(point.displayTokens)} tokens
      </div>
      <div className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        耗时 {timeLabel(point.duration_ms)}
      </div>
    </div>
  );
}
