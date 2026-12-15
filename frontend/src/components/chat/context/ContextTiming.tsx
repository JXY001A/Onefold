import type { ContextRunDetail, ContextStepSummary } from "../../../lib/context";

type Props = {
  timing: ContextRunDetail["timing"];
  step: ContextStepSummary | null;
};

function seconds(ms: number): string {
  if (ms <= 0) return "—";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

/** 概览底部耗时条：总耗时 / 模型 / 工具 / 其他 / 本步吞吐。 */
export default function ContextTiming({ timing, step }: Props) {
  const total = timing.total_ms || timing.model_ms + timing.tool_ms;
  const other = Math.max(0, total - timing.model_ms - timing.tool_ms);
  const speed = step && step.elapsed_ms > 0 ? step.tokens_out / (step.elapsed_ms / 1000) : null;
  const metric = "font-mono text-mono-sm font-semibold tabular-nums text-light-on-surface dark:text-dark-on-surface";
  return (
    <div className="flex flex-wrap items-center gap-x-gutter-sm gap-y-gutter-xs border-t border-light-outline-variant pt-gutter-sm font-label text-label-sm text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
      <span>耗时</span>
      <span className={metric}>{seconds(total)}</span>
      <span className="text-light-outline-variant dark:text-dark-outline-variant">|</span>
      <span>
        模型 <b className={metric}>{seconds(timing.model_ms)}</b>
      </span>
      <span>
        工具 <b className={metric}>{seconds(timing.tool_ms)}</b>
      </span>
      <span>
        其他 <b className={metric}>{seconds(other)}</b>
      </span>
      <span className="ml-auto">
        本步 {seconds(step?.elapsed_ms ?? 0)}
        {speed !== null && ` · 输出 ${speed.toFixed(0)} tok/s`}
      </span>
    </div>
  );
}
