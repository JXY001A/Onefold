import { useEffect, useMemo, useState } from "react";
import InboxDetail from "../components/inbox/InboxDetail";
import InboxList from "../components/inbox/InboxList";
import Button from "../components/ui/button";
import Chip from "../components/ui/chip";
import { EmptyText } from "../components/ui/kit";
import type { InboxItem } from "../lib/inbox";
import { useInbox } from "../store/inbox";

type Filter = "all" | "unread" | "memory";

/** 通用消息盒子：左侧列表，右侧详情；进入页面不自动全部已读。 */
export default function Inbox() {
  const items = useInbox((state) => state.items);
  const unread = useInbox((state) => state.unread);
  const ownerKey = useInbox((state) => state.ownerKey);
  const nextBefore = useInbox((state) => state.nextBefore);
  const hydrate = useInbox((state) => state.hydrate);
  const loadMore = useInbox((state) => state.loadMore);
  const markRead = useInbox((state) => state.markRead);
  const markAllRead = useInbox((state) => state.markAllRead);
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (ownerKey) void hydrate();
  }, [hydrate, ownerKey]);

  const filtered = useMemo(() => {
    if (filter === "unread") return items.filter((item) => !item.read_at);
    if (filter === "memory") return items.filter((item) => item.type === "memory.extracted");
    return items;
  }, [filter, items]);

  const selected = filtered.find((item) => item.id === selectedId) ?? filtered[0] ?? null;

  const choose = (item: InboxItem) => {
    setSelectedId(item.id);
    if (!item.read_at) void markRead([item.id]);
  };

  return (
    <div className="flex-1 overflow-y-auto bg-light-background dark:bg-dark-background">
      <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-gutter-md px-gutter-lg py-gutter-lg">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">消息盒子</h1>
            <p className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              记忆提取、系统通知与后续业务消息统一收口。
            </p>
          </div>
          <Button variant="secondary" size="sm" disabled={unread === 0} onClick={() => void markAllRead()}>
            全部已读
          </Button>
        </div>

        <div className="flex items-center gap-1">
          <Chip active={filter === "all"} onClick={() => setFilter("all")}>全部</Chip>
          <Chip active={filter === "unread"} onClick={() => setFilter("unread")}>未读 {unread > 0 ? unread : ""}</Chip>
          <Chip active={filter === "memory"} onClick={() => setFilter("memory")}>记忆提取</Chip>
        </div>

        {filtered.length === 0 ? (
          <EmptyText>当前没有消息。</EmptyText>
        ) : (
          <section className="grid items-start gap-gutter-md lg:grid-cols-[1.2fr_1fr]">
            <div className="flex flex-col gap-gutter-sm">
              <InboxList items={filtered} selectedId={selected?.id ?? null} onSelect={choose} />
              {nextBefore && (
                <Button variant="ghost" size="sm" className="self-center" onClick={() => void loadMore()}>
                  加载更早消息
                </Button>
              )}
            </div>
            <InboxDetail item={selected} />
          </section>
        )}
      </main>
    </div>
  );
}
