import { useNavigate } from "react-router-dom";
import type { InboxItem } from "../../lib/inbox";
import { inboxKind } from "../../lib/inboxKinds";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { EmptyText } from "../ui/kit";

type Props = { item: InboxItem | null };

/** 消息详情：正文、记忆条目和目标页入口。 */
export default function InboxDetail({ item }: Props) {
  const navigate = useNavigate();
  if (!item) return <EmptyText>选择一条消息查看详情。</EmptyText>;
  const kind = inboxKind(item.type);
  const target = kind.target?.(item);
  const memories = item.payload.items ?? [];

  return (
    <aside className="flex flex-col gap-gutter-md rounded border border-light-outline-variant bg-light-surface p-gutter-md dark:border-dark-outline-variant dark:bg-dark-surface">
      <div className="flex items-start gap-gutter-sm">
        <span className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-full bg-light-primary-container text-light-primary dark:bg-dark-primary-container dark:text-dark-primary">
          <Icon name={kind.icon} size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">{item.title}</h2>
          <p className="mt-0.5 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
            {kind.label} ·{" "}
            {item.created_at ? new Date(item.created_at).toLocaleString("zh-CN") : "时间未记录"}
          </p>
        </div>
      </div>
      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        {item.body}
      </p>
      {memories.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">记忆内容</span>
          {memories.map((memory, index) => (
            <div
              key={`${memory.id || index}`}
              className="rounded border border-light-outline-variant bg-light-surface-container-low px-gutter-sm py-1.5 font-body text-body-sm text-light-on-surface dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-on-surface"
            >
              {memory.text}
            </div>
          ))}
        </div>
      )}
      {target && (
        <Button size="sm" className="self-start" onClick={() => navigate(target)}>
          打开记忆中心
        </Button>
      )}
    </aside>
  );
}
