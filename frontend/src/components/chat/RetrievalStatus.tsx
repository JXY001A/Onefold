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
  /** 点击单条工具时打开详情抽屉并定位到该调用 */
  onOpenTool?: (toolId: string) => void;
};

/** 统一运行过程卡：合并运行状态与工具调用轨迹；运行中使用明显旋转指示。 */
export default function RetrievalStatus({ tools, activity, running = false, onOpenDetails, onOpenTool }: Props) {
  // 运行过程默认收起，避免大量工具调用撑高消息流；需要时点击标题或“查看工具详情”展开
  const [open, setOpen] = useState(false);
  const hasTools = tools.length > 0;
  const active = running || activity?.state === "tool_running";
  const hits = tools.reduce((sum, tool) => sum + hitCount(tool.data, tool.name), 0);

  if (!activity && !hasTools) return null;

  const toolSummary = hasTools
    ? `${tools.length} 次工具调用${hits > 0 ? ` · ${hits} 个网页` : ""}`
    : "";
  const summary = (
    <div className="flex min-w-0 flex-1 items-center gap-gutter-sm">
      {activity ? (
        <RunActivity activity={activity} running={running} toolSummary={toolSummary} />
      ) : (
        <>
          <Icon name="check_circle" size={18} className="shrink-0 text-light-primary dark:text-dark-primary" />
          <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            {toolSummary || "工具调用"}
          </span>
        </>
      )}
      {hasTools && (
        <Icon
          name="expand_more"
          size={16}
          className={`shrink-0 text-light-outline transition-transform duration-state-change dark:text-dark-outline ${
            open ? "rotate-180" : ""
          }`}
        />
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
    <div className={`rounded-md border bg-light-surface dark:bg-dark-surface ${cardTone}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full cursor-pointer items-center gap-gutter-sm rounded-md px-gutter-md py-gutter-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
      >
        {summary}
      </button>

      {open && (
      <div className="grid grid-cols-1 gap-gutter-sm border-t border-light-outline-variant px-gutter-md py-gutter-sm sm:grid-cols-2 dark:border-dark-outline-variant">
        {tools.map((tool) => (
          <Button
            key={tool.id}
            variant="ghost"
            size="xs"
            className="!h-auto w-full !justify-start !gap-1.5 !px-1.5 !py-1.5 text-left font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
            title="查看该工具的调用详情"
            onClick={() => (onOpenTool ? onOpenTool(tool.id) : onOpenDetails?.())}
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
            <span className="min-w-0 flex-1 truncate font-mono text-mono-sm text-light-outline dark:text-dark-outline">
              {clip(toolTarget(tool.args, tool.data), 28)}
            </span>
            <Icon name="chevron_right" size={14} className="shrink-0 text-light-outline dark:text-dark-outline" />
          </Button>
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
      )}
    </div>
  );
}
