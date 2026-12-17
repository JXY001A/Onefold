import { useState } from "react";
import type { RunActivity as RunActivityState } from "../../lib/activity";
import type { ToolRun } from "../../lib/chat";
import { clip, hitCount, toolLabel, toolTarget } from "../../lib/tools";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import RunActivity from "./RunActivity";

type Props = {
  tools: ToolRun[];
  activity?: RunActivityState | null;
  running?: boolean;
  /** 打开抓取详情抽屉（业务入口保留） */
  onOpenDetails?: () => void;
};

/** 统一运行过程卡：合并运行状态与工具调用轨迹；运行中使用明显旋转指示。 */
export default function RetrievalStatus({ tools, activity, running = false, onOpenDetails }: Props) {
  const [open, setOpen] = useState(true);
  const hasTools = tools.length > 0;
  const active = running || activity?.state === "tool_running";
  const hits = tools.reduce((sum, tool) => sum + hitCount(tool.data, tool.name), 0);

  if (!activity && !hasTools) return null;

  const summary = (
    <div className="flex min-w-0 flex-1 flex-col gap-gutter-xs">
      <div className="flex min-w-0 items-center gap-gutter-sm">
        {activity ? (
          <RunActivity activity={activity} running={running} />
        ) : (
          <>
            <Icon name="check_circle" size={18} className="shrink-0 text-light-primary dark:text-dark-primary" />
            <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              {tools.length} 次工具调用
            </span>
          </>
        )}
        {hasTools && (
          <Icon
            name="expand_more"
            size={16}
            className="shrink-0 text-light-outline transition-transform duration-state-change group-open:rotate-180 dark:text-dark-outline"
          />
        )}
      </div>
      {activity && hasTools && (
        <span className="flex min-w-0 flex-wrap items-center gap-x-gutter-sm gap-y-1 pl-gutter-lg font-label text-label-sm text-light-outline dark:text-dark-outline">
          <span>{tools.length} 次工具调用</span>
          {hits > 0 && <span>· {hits} 个网页</span>}
        </span>
      )}
    </div>
  );

  const cardTone = active
    ? "border-light-primary/30 dark:border-dark-primary/30"
    : "border-light-outline-variant dark:border-dark-outline-variant";

  if (!hasTools) {
    return (
      <div className={`rounded-md border bg-light-surface px-gutter-md py-gutter-sm dark:bg-dark-surface ${cardTone}`}>
        {summary}
      </div>
    );
  }

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={`group rounded-md border bg-light-surface dark:bg-dark-surface ${cardTone}`}
    >
      <summary className="flex cursor-pointer list-none items-center gap-gutter-sm px-gutter-md py-gutter-sm [&::-webkit-details-marker]:hidden">
        {summary}
      </summary>

      <div className="grid grid-cols-1 gap-gutter-sm border-t border-light-outline-variant px-gutter-md py-gutter-sm sm:grid-cols-2 dark:border-dark-outline-variant">
        {tools.map((tool) => (
          <div
            key={tool.id}
            className="flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
          >
            <Icon
              name={tool.status === "running" ? "progress_activity" : tool.status === "error" ? "error" : "check_circle"}
              size={14}
              className={`${tool.status === "running" ? "of-spin " : ""}${
                tool.status === "error" ? "text-light-warning-strong dark:text-dark-warning" : "text-light-primary dark:text-dark-primary"
              }`}
            />
            <span className="shrink-0 text-light-on-surface dark:text-dark-on-surface">
              {toolLabel(tool.name, tool.data)}
            </span>
            <span className="min-w-0 truncate font-mono text-mono-sm text-light-outline dark:text-dark-outline">
              {clip(toolTarget(tool.args, tool.data), 28)}
            </span>
          </div>
        ))}
        {onOpenDetails && (
          <Button
            variant="text"
            size="xs"
            onClick={onOpenDetails}
            className="justify-self-start font-label text-label-sm text-light-primary underline underline-offset-2 dark:text-dark-primary"
          >
            查看工具详情
          </Button>
        )}
      </div>
    </details>
  );
}
