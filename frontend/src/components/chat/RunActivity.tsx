import { useEffect, useState } from "react";
import { defaultActivityText, type RunActivity as RunActivityState } from "../../lib/activity";
import Icon from "../ui/Icon";

type Props = {
  activity: RunActivityState | null;
  running: boolean;
  /** 工具调用摘要（如 31 次工具调用），与步骤/耗时同一行展示 */
  toolSummary?: string;
};

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes > 0 ? `${minutes}:${String(rest).padStart(2, "0")}` : `${seconds}s`;
}

/** 运行中旋转指示环：主色轨道 + 旋转亮弧 + 中心圆点，遵守 reduced-motion。 */
export function RunningSpinner({ size = "md", className = "" }: { size?: "sm" | "md"; className?: string }) {
  const box = size === "sm" ? "h-4 w-4" : "h-5 w-5";
  const dot = size === "sm" ? "h-1.5 w-1.5" : "h-2 w-2";
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${box} ${className}`} aria-hidden="true">
      <span className="absolute inset-0 rounded-full border-2 border-light-primary/20 dark:border-dark-primary/25" />
      <span className="of-spin absolute inset-0 rounded-full border-2 border-transparent border-r-light-primary border-t-light-primary dark:border-r-dark-primary dark:border-t-dark-primary" />
      <span className={`relative rounded-full bg-light-primary dark:bg-dark-primary ${dot}`} />
    </span>
  );
}

/** 运行状态头部：阶段文案、步骤进度与耗时；不包含外层卡片。 */
export default function RunActivity({ activity, running, toolSummary = "" }: Props) {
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
          ? "text-light-error-strong dark:text-dark-error"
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
              ? "text-light-error-strong dark:text-dark-error"
              : "text-light-primary dark:text-dark-primary"
          }`}
        />
      )}
      <span className="min-w-0 flex-1 truncate font-label text-label-md">{main}</span>
      {toolSummary && (
        <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">
          {toolSummary}
        </span>
      )}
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
