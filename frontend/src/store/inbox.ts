import { create } from "zustand";
import {
  fetchInbox,
  fetchUnread,
  markAllInboxRead,
  markInboxRead,
  type InboxEvent,
  type InboxItem,
} from "../lib/inbox";

type Status = "idle" | "connecting" | "open" | "error";

type InboxState = {
  ownerKey: string | null;
  items: InboxItem[];
  unread: number;
  cursor: number;
  nextBefore: number | null;
  status: Status;
  popups: InboxItem[];
  setOwner: (ownerKey: string | null) => void;
  reset: () => void;
  hydrate: () => Promise<void>;
  hydrateUnread: () => Promise<void>;
  loadMore: () => Promise<void>;
  applyEvent: (event: InboxEvent) => void;
  markRead: (ids: string[]) => Promise<void>;
  markAllRead: () => Promise<void>;
  dismissPopup: (id: string) => void;
};

const MAX_POPUPS = 2;

function mergeItem(items: InboxItem[], next: InboxItem): InboxItem[] {
  const map = new Map(items.map((item) => [item.id, item]));
  map.set(next.id, next);
  return [...map.values()].sort((a, b) => b.seq - a.seq);
}

export const useInbox = create<InboxState>((set, get) => ({
  ownerKey: null,
  items: [],
  unread: 0,
  cursor: 0,
  nextBefore: null,
  status: "idle",
  popups: [],

  setOwner: (ownerKey) => {
    if (ownerKey === get().ownerKey) return;
    set({
      ownerKey,
      items: [],
      unread: 0,
      cursor: 0,
      nextBefore: null,
      status: "idle",
      popups: [],
    });
  },

  reset: () =>
    set({ ownerKey: null, items: [], unread: 0, cursor: 0, nextBefore: null, popups: [], status: "idle" }),

  hydrate: async () => {
    if (!get().ownerKey) return;
    const page = await fetchInbox();
    set({
      items: page.items,
      unread: page.unread,
      nextBefore: page.next_before,
      cursor: page.items.reduce((max, item) => Math.max(max, item.seq), 0),
    });
  },

  loadMore: async () => {
    const before = get().nextBefore;
    if (!before) return;
    const page = await fetchInbox(before);
    set((state) => ({
      items: [...state.items, ...page.items],
      unread: page.unread,
      nextBefore: page.next_before,
    }));
  },

  applyEvent: (event) => {
    if (event.event === "ready") {
      set({
        status: "open",
        unread: event.unread,
        cursor: Math.max(get().cursor, event.cursor),
      });
      return;
    }
    if (event.event === "resync") {
      set({ cursor: Math.max(get().cursor, event.cursor) });
      return;
    }
    if (event.event === "error") {
      set({ status: "error" });
      return;
    }
    const item = event.message;
    const exists = get().items.some((entry) => entry.id === item.id);
    const shouldPopup =
      !exists &&
      !item.read_at &&
      !window.location.pathname.startsWith("/inbox") &&
      document.visibilityState === "visible";
    set((state) => ({
      items: mergeItem(state.items, item),
      unread: item.read_at ? state.unread : state.unread + (exists ? 0 : 1),
      cursor: Math.max(state.cursor, item.seq),
      popups: shouldPopup ? [...state.popups, item].slice(-MAX_POPUPS) : state.popups,
    }));
  },

  markRead: async (ids) => {
    if (ids.length === 0) return;
    const now = new Date().toISOString();
    set((state) => ({
      items: state.items.map((item) =>
        ids.includes(item.id) && !item.read_at ? { ...item, read_at: now } : item,
      ),
      unread: Math.max(
        0,
        state.unread -
          state.items.filter((item) => ids.includes(item.id) && !item.read_at).length,
      ),
      popups: state.popups.filter((item) => !ids.includes(item.id)),
    }));
    await markInboxRead(ids);
  },

  markAllRead: async () => {
    set((state) => ({
      items: state.items.map((item) => ({
        ...item,
        read_at: item.read_at ?? new Date().toISOString(),
      })),
      unread: 0,
      popups: [],
    }));
    await markAllInboxRead();
  },

  dismissPopup: (id) =>
    set((state) => ({ popups: state.popups.filter((item) => item.id !== id) })),

  hydrateUnread: async () => {
    if (!get().ownerKey) return;
    const { unread } = await fetchUnread();
    set({ unread });
  },
}));
