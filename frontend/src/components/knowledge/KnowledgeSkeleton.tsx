import Skeleton from "../ui/skeleton";

const TREE_ROWS = [
  { indent: false, width: "w-2/3" },
  { indent: true, width: "w-1/2" },
  { indent: true, width: "w-5/6" },
  { indent: false, width: "w-3/5" },
  { indent: true, width: "w-2/3" },
  { indent: true, width: "w-1/2" },
];

/** 知识库目录树骨架：头部 44px、带引导线的行与底部索引汇总都贴近真实目录。 */
export function KnowledgeTreeSkeleton() {
  return (
    <div className="flex h-full min-h-0 flex-col" role="status" aria-label="正在加载知识库目录">
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-light-outline-variant px-3 dark:border-dark-outline-variant">
        <div className="flex items-center gap-2">
          <Skeleton className="h-5 w-5 rounded-sm" />
          <Skeleton className="h-4 w-20" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-3 w-9" />
          <Skeleton className="h-5 w-5 rounded-sm" />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-2">
        {TREE_ROWS.map((row, index) => (
          <div
            key={index}
            className={`flex items-center gap-2 py-1 ${
              row.indent ? "ml-3 border-l border-light-outline-variant pl-2 dark:border-dark-outline-variant" : ""
            }`}
          >
            <Skeleton className="h-4 w-4 shrink-0" />
            <Skeleton className={`h-3.5 ${row.width}`} />
          </div>
        ))}
      </div>
      <div className="flex h-8 shrink-0 items-center justify-between border-t border-light-outline-variant px-3 dark:border-dark-outline-variant">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-3 w-8" />
      </div>
    </div>
  );
}

/** 知识页详情骨架：标题、元信息、段落与正文块。 */
export function KnowledgeDetailSkeleton() {
  return (
    <div className="flex h-full flex-col gap-gutter-md p-gutter-md" role="status" aria-label="正在加载知识页">
      <div className="flex items-center justify-between gap-gutter-sm">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-6 w-24" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="h-5 w-20" />
        <Skeleton className="h-5 w-14" />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
      </div>
      <Skeleton className="h-28 w-full" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-10/12" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}
