import { useEffect, useState } from "react";
import { defaultActivityText, type RunActivity as RunActivityState } from "../../lib/activity";
import Icon from "../ui/Icon";

type Props = {
  activity: RunActivityState | null;
  running: boolean;
};

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes}:${String(rest).padStart(2, "0")}` : `${seconds}s`;
}

/** 运行中旋转指示环：明显但不夸张，并遵守 reduced-motion。 */
export function RunningSpinner() {
  return (
    <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
      <span className="absolute inset-0 rounded-full border-2 border-light-primary/20 dark:border-dark-primary/20" />
      <span className="of-spin absolute inset-0 rounded-full border-2 border-transparent border-r-light-primary border-t-light-primary dark:border-r-dark-primary dark:border-t-dark-primary" />
    </span>
  );
}

/** 运行状态头部：阶段文案、步骤进度与耗时；不包含外层卡片。 */
export default function RunActivity({ activity, running }: Props) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running) {
      setNow(Date.now());
      return;
    }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, activity?.startedAt]);

  if (!activity) return null;
  const { state, tool } = activity;
  const main = tool?.label
    ? `正在执行：${tool.label}${tool.target ? `「${tool.target}」` : ""}`
    : activity.text || defaultActivityText(state);
  const stepText = activity.step && activity.maxSteps
    ? `第 ${activity.step}/${activity.maxSteps} 步`
    : "";
  const elapsed = formatElapsed((running ? now : activity.updatedAt) - activity.startedAt);
  const active = running || ["queued", "thinking", "generating", "tool_running", "finalizing"].includes(state);
  const failed = state === "error";
  const finished = state === "done" || state === "cancelled";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex min-w-0 flex-1 items-center gap-gutter-sm ${
        failed
          ? "text-light-error dark:text-dark-error"
          : finished
            ? "text-light-on-surface-variant dark:text-dark-on-surface-variant"
            : "text-light-on-surface dark:text-dark-on-surface"
      }`}
    >
      {active ? (
        <RunningSpinner />
      ) : (
        <Icon
          name={failed ? "error" : state === "cancelled" ? "cancel" : "check_circle"}
          size={18}
          className={`shrink-0 ${
            failed
              ? "text-light-error dark:text-dark-error"
              : "text-light-primary dark:text-dark-primary"
          }`}
        />
      )}
      <span className="min-w-0 flex-1 truncate font-label text-label-md">{main}</span>
      {stepText && !finished && (
        <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
          {stepText}
        </span>
      )}
      {(active || state === "done") && (
        <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
          {active ? `已运行 ${elapsed}` : `用时 ${elapsed}`}
        </span>
      )}
    </div>
  );
}
