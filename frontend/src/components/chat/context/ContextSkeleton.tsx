import { Card } from "../../ui/kit";

const LINE_WIDTHS = ["w-full", "w-11/12", "w-3/4", "w-5/6", "w-2/3"];

function Bar({ className = "" }: { className?: string }) {
  return (
    <span
      className={`animate-pulse rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high ${className}`}
    />
  );
}

/** 上下文快照尚未落库时的骨架屏，避免空面板与刷新闪烁。 */
export default function ContextSkeleton() {
  return (
    <div className="flex flex-col gap-gutter-md" role="status" aria-live="polite" aria-busy="true">
      <div className="flex items-center gap-2 px-1">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-light-primary dark:bg-dark-primary" />
        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
          上下文分析中…
        </span>
      </div>
      <div className="grid gap-gutter-md lg:grid-cols-2">
        <Card className="p-gutter-sm">
          <div className="flex flex-col gap-gutter-sm">
            <Bar className="h-3 w-1/3" />
            <Bar className="h-6 w-2/3" />
            <Bar className="h-2 w-full" />
            <div className="grid grid-cols-3 gap-2">
              {LINE_WIDTHS.slice(0, 6).map((width, index) => (
                <Bar key={index} className={`h-2 ${width}`} />
              ))}
            </div>
          </div>
        </Card>
        <Card className="p-gutter-sm">
          <div className="flex flex-col gap-gutter-sm">
            <Bar className="h-3 w-1/2" />
            {LINE_WIDTHS.map((width, index) => (
              <Bar key={index} className={`h-7 ${width}`} />
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
