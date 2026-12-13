import type { InboxItem } from "../../lib/inbox";
import { inboxKind } from "../../lib/inboxKinds";
import Icon from "../ui/Icon";

function when(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Props = {
  items: InboxItem[];
  selectedId: string | null;
  onSelect: (item: InboxItem) => void;
};

/** 消息列表：类型、标题、摘要、时间和未读点。 */
export default function InboxList({ items, selectedId, onSelect }: Props) {
  return (
    <div className="flex flex-col gap-1">
      {items.map((item) => {
        const kind = inboxKind(item.type);
        const active = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item)}
            className={`flex w-full items-start gap-gutter-sm rounded border px-gutter-sm py-2 text-left transition-colors ${
              active
                ? "border-light-primary bg-light-primary-container dark:border-dark-primary dark:bg-dark-primary-container"
                : "border-light-outline-variant bg-light-surface hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:bg-dark-surface dark:hover:bg-dark-surface-container-high"
            }`}
          >
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
              <Icon name={kind.icon} size={15} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                {!item.read_at && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-light-primary dark:bg-dark-primary" />}
                <span className="truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  {item.title}
                </span>
              </span>
              <span className="mt-0.5 block truncate font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {item.body}
              </span>
              <span className="mt-1 flex items-center gap-2 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                {kind.label} · {when(item.created_at)}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
