import { durationLabel, segmentColor, tokenLabel } from "../../../lib/contextInsight";
import { timelineSegments, type ContextMode, type TimelinePoint } from "../../../lib/contextTimeline";
import Icon from "../../ui/Icon";

type Props = {
  point: TimelinePoint;
  mode: ContextMode;
  x: number;
  y: number;
  below: boolean;
};

/** 时间线悬停浮层：轮次总量、四段构成占比、步数与耗时。 */
export default function ContextTimelineTooltip({ point, mode, x, y, below }: Props) {
  const segments = timelineSegments(point.displayCategories);
  const total = segments.reduce((sum, item) => sum + item.tokens, 0);
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-30 w-max max-w-[240px] rounded-sm border border-light-outline-variant bg-light-surface p-gutter-sm shadow-lg dark:border-dark-outline-variant dark:bg-dark-surface-container"
      style={{
        left: x,
        top: y,
        transform: `translate(-50%, ${below ? "0" : "-100%"})`,
      }}
    >
      <div className="font-label text-label-sm font-semibold tabular-nums text-light-on-surface dark:text-dark-on-surface">
        第 {point.turn_no} 轮 · {tokenLabel(total)}
      </div>
      <div className="mt-gutter-xs flex flex-col gap-0.5">
        {segments.filter((item) => item.tokens > 0).map((item) => (
          <div
            key={item.key}
            className="flex items-center gap-1.5 font-label text-label-sm text-light-outline dark:text-dark-outline"
          >
            <span className={`h-2 w-2 shrink-0 rounded-sm ${segmentColor(item.key)}`} />
            <span>{item.label}</span>
            <b className="ml-auto font-mono text-mono-sm font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {tokenLabel(item.tokens)}
            </b>
            <b className="w-11 text-right font-mono text-mono-sm font-normal tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {total > 0 ? `${((item.tokens / total) * 100).toFixed(1)}%` : "0%"}
            </b>
          </div>
        ))}
      </div>
      {point.compressions?.length ? (
        <div className="mt-gutter-xs border-t border-light-outline-variant pt-gutter-xs dark:border-dark-outline-variant">
          <div className="flex items-center gap-1 font-label text-label-sm font-semibold text-light-primary dark:text-dark-primary">
            <Icon name="compress" size={12} />
            压缩生效
          </div>
          {point.compressions.map((item) => (
            <div
              key={item.summary_id}
              className="mt-0.5 font-label text-label-sm text-light-outline dark:text-dark-outline"
            >
              第 {item.from_turn_no}–{item.to_turn_no} 轮 → 摘要 {tokenLabel(item.summary_tokens)}
              {item.source_tokens > 0 ? `（原约 ${tokenLabel(item.source_tokens)}）` : ""}
              {item.pending ? " · 下一轮生效" : ""}
            </div>
          ))}
        </div>
      ) : null}
      <div className="mt-gutter-xs font-mono text-mono-sm text-light-outline dark:text-dark-outline">
        {mode === "total" ? "累计" : "增量"} · {point.steps} 步 · 耗时 {durationLabel(point.duration_ms)}
      </div>
    </div>
  );
}
