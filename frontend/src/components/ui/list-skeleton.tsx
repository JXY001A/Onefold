import Skeleton from "./skeleton";

/** 列表/表格通用骨架：固定行高，加载完成时不跳动。 */
export default function ListSkeleton({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="加载中" className={`flex flex-col gap-gutter-sm ${className ?? ""}`}>
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="flex items-center gap-gutter-sm rounded border border-light-outline-variant bg-light-surface p-gutter-sm dark:border-dark-outline-variant dark:bg-dark-surface"
        >
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className={`h-3.5 ${index % 2 ? "w-2/3" : "w-1/2"}`} />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}
