import type { ContextRunDetail, ContextStepSummary } from "../../../lib/context";

type Props = {
  timing: ContextRunDetail["timing"];
  step: ContextStepSummary | null;
};

function seconds(ms: number): string {
  if (ms <= 0) return "—";
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

/** 本轮耗时与当前步吞吐：模型 / 工具 / 其他 / 总耗时。 */
export default function ContextTiming({ timing, step }: Props) {
  const total = timing.total_ms || timing.model_ms + timing.tool_ms;
  const other = Math.max(0, total - timing.model_ms - timing.tool_ms);
  const speed = step && step.elapsed_ms > 0
    ? step.tokens_out / (step.elapsed_ms / 1000)
    : null;
  const width = (ms: number) => (total > 0 ? (ms / total) * 100 : 0);
  return (
    <section className="flex flex-col gap-gutter-sm">
      <div className="flex items-baseline justify-between gap-gutter-sm">
        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">耗时</span>
        <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">
          模型本步 {seconds(step?.elapsed_ms ?? 0)}
          {speed !== null && ` · 输出 ${speed.toFixed(0)} tok/s`}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-gutter-sm">
        <div>
          <div className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">{seconds(total)}</div>
          <div className="font-label text-label-sm text-light-outline dark:text-dark-outline">总耗时</div>
        </div>
        <div>
          <div className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">{seconds(timing.model_ms)}</div>
          <div className="font-label text-label-sm text-light-outline dark:text-dark-outline">模型</div>
        </div>
        <div>
          <div className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">{seconds(timing.tool_ms)}</div>
          <div className="font-label text-label-sm text-light-outline dark:text-dark-outline">工具</div>
        </div>
        <div>
          <div className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">{seconds(other)}</div>
          <div className="font-label text-label-sm text-light-outline dark:text-dark-outline">其他</div>
        </div>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high">
        <span className="bg-light-context-3 dark:bg-dark-context-3" style={{ width: `${width(timing.model_ms)}%` }} />
        <span className="bg-light-context-6 dark:bg-dark-context-6" style={{ width: `${width(timing.tool_ms)}%` }} />
        <span className="bg-light-outline-variant dark:bg-dark-outline-variant" style={{ width: `${width(other)}%` }} />
      </div>
    </section>
  );
}
