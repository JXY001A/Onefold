import type { ContextCompressionEvent, ContextRun } from "../../../lib/context";
import { segmentColor } from "../../../lib/contextInsight";
import { timelinePoints, timelineSegments, type ContextMode } from "../../../lib/contextTimeline";
import ContextTimelinePlot from "./ContextTimelinePlot";
import TimelineModeSwitch from "./TimelineModeSwitch";

type Props = {
  runs: ContextRun[];
  compressions?: ContextCompressionEvent[];
  currentRunId: string | null;
  mode: ContextMode;
  onMode: (mode: ContextMode) => void;
  onRun: (id: string) => void;
};

/** 轮次时间线：累计/增量口径切换，固定柱宽全部排开，hover 看分段明细。 */
export default function ContextTimeline({ runs, compressions = [], currentRunId, mode, onMode, onRun }: Props) {
  if (runs.length === 0) return null;
  const points = timelinePoints(runs, mode);
  const max = Math.max(...points.map((point) => point.displayTokens), 1);
  const selected = points.find((point) => point.run_id === currentRunId) ?? points[points.length - 1];
  const legendSegments = timelineSegments(selected.displayCategories).filter((item) => item.tokens > 0);

  return (
    <section className="flex flex-col gap-gutter-sm">
      <div className="flex flex-wrap items-center gap-gutter-sm">
        <span className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">
          轮次时间线
        </span>
        <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
          第 1–{runs.length} 轮 · {mode === "total" ? "累计" : "增量"}
        </span>
        <div className="ml-auto">
          <TimelineModeSwitch mode={mode} onMode={onMode} />
        </div>
      </div>

      <ContextTimelinePlot
        points={points}
        compressions={compressions}
        max={max}
        mode={mode}
        currentRunId={currentRunId}
        onRun={onRun}
      />

      <div key={mode} className="flex animate-context-fade-in flex-wrap items-center gap-x-gutter-md gap-y-gutter-xs">
        {legendSegments.map((segment) => (
          <span
            key={segment.key}
            className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-outline dark:text-dark-outline"
          >
            <span className={`h-2 w-2 rounded-sm ${segmentColor(segment.key)}`} />
            {segment.label}
          </span>
        ))}
      </div>
      <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">
        悬停查看该轮上下文构成，点击选中并跳转到对应会话轮次。
      </p>
    </section>
  );
}
