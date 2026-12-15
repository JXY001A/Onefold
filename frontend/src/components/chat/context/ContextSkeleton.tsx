import { Card } from "../../ui/kit";
import Icon from "../../ui/Icon";

function Line({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`of-skeleton block rounded-sm ${className}`} />;
}

const TIMELINE_BARS = [28, 44, 36, 62, 48, 74, 56, 68, 40];
const CATEGORY_ROWS = ["w-20", "w-28", "w-16"];

/** 上下文洞察骨架屏：结构对齐真实三卡（概览 / 时间线 / 浏览器），避免加载完成时布局跳动。 */
export default function ContextSkeleton() {
  return (
    <div className="flex flex-col gap-gutter-md" role="status" aria-live="polite" aria-busy="true">
      <div className="flex items-center gap-gutter-sm px-1">
        <Icon name="progress_activity" size={18} className="of-spin shrink-0 text-light-primary dark:text-dark-primary" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">正在整理上下文洞察…</span>
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">首轮完成后自动更新</span>
        </div>
      </div>

      <Card className="flex flex-col gap-gutter-md p-gutter-md">
        <div aria-hidden="true" className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <Line className="h-3.5 w-20" />
            <div className="flex items-center gap-gutter-sm">
              <Line className="h-3 w-24" />
              <Line className="h-5 w-14 rounded-full" />
            </div>
          </div>
          <div className="flex items-end justify-between">
            <Line className="h-7 w-28" />
            <Line className="h-3 w-20" />
          </div>
          <Line className="h-3 w-44" />
          <div className="flex items-center gap-gutter-sm">
            <Line className="h-3 w-10" />
            <Line className="h-4 flex-1 rounded-full" />
            <Line className="h-3 w-16" />
          </div>
          <div className="flex flex-wrap gap-x-gutter-md gap-y-gutter-xs">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className="flex items-center gap-1.5">
                <Line className="h-2 w-2 rounded-sm" />
                <Line className="h-2.5 w-14" />
              </span>
            ))}
          </div>
          <div className="flex items-center justify-between gap-gutter-sm border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex flex-col gap-1">
                <Line className="h-3 w-10" />
                <Line className="h-2.5 w-8" />
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card className="flex flex-col gap-gutter-md p-gutter-md">
        <div aria-hidden="true" className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <Line className="h-3.5 w-20" />
              <Line className="h-3 w-28" />
            </div>
            <Line className="h-6 w-20" />
          </div>
          <div className="flex gap-gutter-sm">
            <div className="flex h-36 w-10 shrink-0 flex-col justify-between">
              {[0, 1, 2, 3, 4].map((i) => <Line key={i} className="h-2.5 w-8 self-end" />)}
            </div>
            <div className="flex min-w-0 flex-1 items-end gap-1 border-b border-light-outline-variant pb-1 dark:border-dark-outline-variant">
              {TIMELINE_BARS.map((height, index) => (
                <div key={index} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="of-skeleton w-3 rounded-t-bar" style={{ height: `${height}%` }} />
                  <Line className="h-2.5 w-4" />
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-gutter-md">
            {[0, 1, 2].map((i) => (
              <span key={i} className="flex items-center gap-1.5">
                <Line className="h-2 w-2 rounded-sm" />
                <Line className="h-2.5 w-12" />
              </span>
            ))}
          </div>
          <Line className="h-2.5 w-48" />
        </div>
      </Card>

      <Card className="flex flex-col gap-gutter-md p-gutter-md">
        <div aria-hidden="true" className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <Line className="h-3.5 w-20" />
              <Line className="h-3 w-16" />
            </div>
            <Line className="h-3 w-14" />
          </div>
          {CATEGORY_ROWS.map((width, index) => (
            <div key={width} className="flex flex-col gap-gutter-sm border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
              <div className="flex items-center gap-gutter-sm">
                <Line className="h-3 w-3" />
                <Line className="h-2.5 w-2.5 rounded-sm" />
                <Line className={`h-3 ${width}`} />
                <span className="flex-1" />
                <Line className="h-3 w-10" />
                <Line className="h-3 w-8" />
              </div>
              {index === 0 && (
                <div className="ml-gutter-md flex flex-col gap-gutter-xs border-l border-light-outline-variant pl-gutter-sm dark:border-dark-outline-variant">
                  <Line className="h-3 w-4/5" />
                  <Line className="h-3 w-3/5" />
                  <div className="of-skeleton mt-gutter-xs h-12 w-full rounded-sm" />
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
