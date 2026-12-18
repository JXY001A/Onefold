import { useState } from "react";
import type { PlanItemStatus, RunPlan } from "../../lib/planTypes";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { Badge } from "../ui/kit";

const STATUS_LABEL: Record<string, string> = {
  pending: "待规划",
  running: "进行中",
  done: "已完成",
  failed: "未完成",
  cancelled: "已取消",
};

const ITEM_ICON: Record<PlanItemStatus, string> = {
  pending: "radio_button_unchecked",
  in_progress: "progress_activity",
  done: "check_circle",
  failed: "error",
  skipped: "remove_circle",
};

/** 仅当前 Run 运行中展示的任务计划条；本轮结束后由上层隐藏，不在历史会话残留。 */
export default function PlanStrip({ plan }: { plan: RunPlan | null }) {
  const [open, setOpen] = useState(false);
  if (!plan || plan.items.length === 0) return null;

  const counts = plan.counts;
  const current = plan.items.find((item) => item.id === plan.current_item_id);
  const summary = plan.status === "done"
    ? `计划完成 ${counts.done}/${counts.total}`
    : plan.status === "failed" || plan.status === "cancelled"
      ? `计划未完成 ${counts.done}/${counts.total}`
      : current?.title || "正在规划任务";

  return (
    <div className="mb-gutter-md overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-low dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
      <Button
        variant="ghost"
        onClick={() => setOpen((value) => !value)}
        className="!h-auto w-full !justify-between gap-gutter-sm px-gutter-md py-gutter-sm text-left"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Icon name="checklist" size={16} className="shrink-0 text-light-primary dark:text-dark-primary" />
          <span className="truncate font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">{summary}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <Badge tone={plan.status === "done" ? "primary" : plan.status === "failed" || plan.status === "cancelled" ? "warning" : "neutral"}>
            {STATUS_LABEL[plan.status] ?? plan.status}
          </Badge>
          <Icon name={open ? "expand_less" : "expand_more"} size={16} className="text-light-outline dark:text-dark-outline" />
        </span>
      </Button>
      {open && (
        <div className="flex flex-col gap-1 border-t border-light-outline-variant px-gutter-md py-gutter-sm dark:border-dark-outline-variant">
          {plan.items.map((item) => (
            <div key={item.id} className="flex items-center gap-2 font-body text-body-sm">
              <Icon
                name={ITEM_ICON[item.status]}
                size={15}
                className={item.status === "done" ? "text-light-primary dark:text-dark-primary" : "text-light-outline dark:text-dark-outline"}
              />
              <span className={item.status === "done" ? "text-light-outline line-through dark:text-dark-outline" : "text-light-on-surface dark:text-dark-on-surface"}>
                {item.title}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
