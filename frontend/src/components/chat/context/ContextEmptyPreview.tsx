import { Card } from "../../ui/kit";
import Icon from "../../ui/Icon";

const GHOST_BAR_HEIGHTS = [24, 38, 30, 56, 44, 68, 52, 62];
const GHOST_CATEGORIES = [
  { label: "用户消息", dot: "bg-light-context-3 dark:bg-dark-context-3" },
  { label: "助手消息", dot: "bg-light-context-4 dark:bg-dark-context-4" },
  { label: "工具结果", dot: "bg-light-context-5 dark:bg-dark-context-5" },
  { label: "常驻注入", dot: "bg-light-context-standing dark:bg-dark-context-standing" },
];

function GhostLine({ className = "" }: { className?: string }) {
  return <span aria-hidden="true" className={`block rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high ${className}`} />;
}

/** 空态下的未来内容幽灵预览：仅作装饰，展示三张卡未来会呈现的结构。 */
export default function ContextEmptyPreview() {
  return (
    <div aria-hidden="true" className="flex select-none flex-col gap-gutter-md opacity-80">
      <Card className="context-blueprint overflow-hidden p-gutter-md">
        <div className="relative z-10 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">当前上下文</span>
            <span className="rounded-full border border-light-outline-variant px-2 py-0.5 font-label text-label-sm text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
              等待首轮
            </span>
          </div>
          <div className="flex items-end justify-between">
            <GhostLine className="h-7 w-24" />
            <GhostLine className="h-3 w-20" />
          </div>
          <div className="flex h-3.5 overflow-hidden rounded-full bg-light-surface-container-high dark:bg-dark-outline-variant">
            <span className="w-[18%] bg-light-context-3/35 dark:bg-dark-context-3/30" />
            <span className="w-[10%] bg-light-context-5/35 dark:bg-dark-context-5/30" />
          </div>
          <div className="flex flex-wrap gap-x-gutter-sm gap-y-gutter-xs">
            {GHOST_CATEGORIES.map((item) => (
              <span key={item.label} className="flex items-center gap-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
                <span className={`h-2 w-2 rounded-sm ${item.dot}`} />
                {item.label}
              </span>
            ))}
          </div>
        </div>
      </Card>

      <Card className="context-blueprint overflow-hidden p-gutter-md">
        <div className="relative z-10 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">轮次时间线</span>
            <GhostLine className="h-5 w-20 rounded-sm" />
          </div>
          <div className="flex h-24 items-end gap-gutter-xs border-b border-light-outline-variant px-gutter-xs pb-1 dark:border-dark-outline-variant">
            {GHOST_BAR_HEIGHTS.map((height, index) => (
              <div key={index} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span
                  className={`w-2.5 rounded-t-bar ${index % 3 === 0 ? "bg-light-context-3/30 dark:bg-dark-context-3/30" : "bg-light-primary/20 dark:bg-dark-primary/25"}`}
                  style={{ height: `${height}%` }}
                />
                <span className="h-2 w-4 rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high" />
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <GhostLine className="h-3 w-28" />
            <GhostLine className="h-3 w-16" />
          </div>
        </div>
      </Card>

      <Card className="context-blueprint overflow-hidden p-gutter-md">
        <div className="relative z-10 flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">上下文浏览器</span>
            <GhostLine className="h-3 w-16" />
          </div>
          {GHOST_CATEGORIES.slice(0, 3).map((item) => (
            <div key={item.label} className="flex items-center gap-2 border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
              <Icon name="chevron_right" size={14} className="text-light-outline dark:text-dark-outline" />
              <span className={`h-2.5 w-2.5 rounded-sm ${item.dot}`} />
              <span className="flex-1 font-label text-label-sm text-light-outline dark:text-dark-outline">{item.label}</span>
              <GhostLine className="h-2 w-12" />
              <GhostLine className="h-2 w-8" />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
