import type { InboxItem } from "./inbox";

export type InboxKind = {
  label: string;
  icon: string;
  tone: "primary" | "success" | "warning";
  target?: (item: InboxItem) => string | null;
};

const KINDS: Record<string, InboxKind> = {
  "memory.extracted": {
    label: "记忆更新",
    icon: "psychology",
    tone: "primary",
    target: (item) => {
      const ids = (item.payload.memory_ids || []).filter(Boolean).join(",");
      const query = new URLSearchParams({ inbox: item.id });
      if (ids) query.set("focus", ids);
      return `/memory?${query.toString()}`;
    },
  },
};

export function inboxKind(type: string): InboxKind {
  return KINDS[type] ?? { label: "系统消息", icon: "notifications", tone: "warning" };
}
