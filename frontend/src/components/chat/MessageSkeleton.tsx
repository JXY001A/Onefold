import Skeleton from "../ui/skeleton";

/** 聊天历史切换骨架：保持消息区的节奏与宽度，避免旧会话停留后硬切。 */
export default function MessageSkeleton() {
  return (
    <div
      role="status"
      aria-label="正在加载历史消息"
      className="mx-auto flex w-full max-w-[800px] flex-col gap-gutter-lg px-gutter-xl py-gutter-lg"
    >
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={index} className={`flex flex-col gap-2 ${index % 2 ? "items-end" : "items-start"}`}>
          <Skeleton className="h-3 w-24" />
          <Skeleton className={`h-16 ${index % 2 ? "w-2/3" : "w-4/5"}`} />
        </div>
      ))}
    </div>
  );
}
