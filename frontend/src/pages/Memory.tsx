import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import MemoryConfirmModal from "../components/memory/MemoryConfirmModal";
import MemoryDetailPanel from "../components/memory/MemoryDetailPanel";
import MemoryEditorModal from "../components/memory/MemoryEditorModal";
import MemoryHeader from "../components/memory/MemoryHeader";
import MemoryListItem from "../components/memory/MemoryListItem";
import MemoryStats, { type MemoryStatsData } from "../components/memory/MemoryStats";
import MemoryToolbar, { type MemoryFilters } from "../components/memory/MemoryToolbar";
import { buildConfirm, type MemoryConfirmState } from "../components/memory/memoryConfirm";
import "../components/memory/memory.css";
import Button from "../components/ui/button";
import Icon from "../components/ui/Icon";
import ListSkeleton from "../components/ui/list-skeleton";
import { useMemory } from "../hooks/useMemory";
import type { MemoryItem } from "../lib/memory";
import { bucketOf, SUBCATEGORY_FILTERS } from "../lib/memoryCategories";
import { useInbox } from "../store/inbox";

const DEFAULT_FILTERS: MemoryFilters = {
  search: "",
  type: "all",
  sort: "updated",
  category: "all",
};

/** 记忆中心（/memory）：列表、详情、编辑与删除均基于真实记忆接口。 */
export default function Memory() {
  const { data, loading, toggle, saveText, removeItem, clearAllItems } = useMemory();
  const [params] = useSearchParams();
  const markInboxRead = useInbox((state) => state.markRead);
  const [filters, setFilters] = useState<MemoryFilters>(DEFAULT_FILTERS);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MemoryItem | null>(null);
  const [confirm, setConfirm] = useState<MemoryConfirmState>(null);

  const focusId = params.get("focus");
  const inboxId = params.get("inbox");
  const items = useMemo(() => (data ? [...data.cards, ...data.notes] : []), [data]);
  const enabled = data?.enabled ?? false;

  useEffect(() => {
    if (inboxId) void markInboxRead([inboxId]);
  }, [inboxId, markInboxRead]);

  useEffect(() => {
    if (!focusId || !items.some((item) => item.id === focusId)) return;
    setFilters(DEFAULT_FILTERS);
    setSelectedId(focusId);
    const timer = window.setTimeout(() => {
      document.getElementById(`memory-item-${focusId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [focusId, items]);

  const stats = useMemo<MemoryStatsData>(() => {
    let usage = 0;
    for (const item of items) usage += item.usage_count;
    return {
      total: items.length,
      cards: data?.cards.length ?? 0,
      notes: data?.notes.length ?? 0,
      usage,
    };
  }, [data, items]);

  const filtered = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    const isSub = (SUBCATEGORY_FILTERS as readonly string[]).includes(filters.category);
    return items
      .filter((m) => {
        if (filters.category !== "all") {
          if (isSub) {
            if ((m.category ?? "其他") !== filters.category) return false;
          } else if (bucketOf(m.category) !== filters.category) {
            return false;
          }
        }
        if (filters.type !== "all" && m.kind !== filters.type) return false;
        if (q) {
          const hay = `${m.text} ${m.category ?? ""} ${bucketOf(m.category)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (filters.sort === "citations") return b.usage_count - a.usage_count;
        if (filters.sort === "created") {
          return (b.created_at ?? b.happened_at ?? "").localeCompare(a.created_at ?? a.happened_at ?? "");
        }
        return (b.updated_at ?? "").localeCompare(a.updated_at ?? "");
      });
  }, [items, filters]);

  const activeId = filtered.some((m) => m.id === selectedId) ? selectedId : filtered[0]?.id ?? null;
  const selected = filtered.find((m) => m.id === activeId) ?? null;

  const confirmBody = buildConfirm(confirm, removeItem, clearAllItems, () => setConfirm(null));

  return (
    <div className="flex-1 overflow-y-auto bg-light-background dark:bg-dark-background">
      <main className="mx-auto flex min-h-full w-full max-w-[1440px] flex-col gap-gutter-md px-gutter-lg py-gutter-lg text-light-on-background dark:text-dark-on-background">
        <MemoryHeader enabled={enabled} onToggleGlobal={toggle} onClearAll={() => setConfirm({ type: "clearAll" })} />

        {!loading && !enabled && (
          <div className="flex items-center justify-between gap-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low px-gutter-md py-gutter-sm text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-on-surface-variant">
            <div className="flex items-center gap-gutter-sm">
              <Icon name="pause_circle" size={18} className="text-light-outline dark:text-dark-outline" />
              <p className="font-body text-body-sm">
                全局记忆已关闭。所有记忆暂时不参与后续 AI 对话，重新开启后恢复。
              </p>
            </div>
            <Button
              variant="text"
              size="sm"
              className="shrink-0 font-label text-label-md text-light-primary dark:text-dark-primary"
              onClick={toggle}
            >
              重新开启
            </Button>
          </div>
        )}

        <MemoryStats stats={stats} />

        {loading ? (
          <div className="grid flex-1 grid-cols-1 items-start gap-gutter-lg lg:grid-cols-[1.85fr_1fr]">
            <ListSkeleton rows={5} />
            <ListSkeleton rows={3} />
          </div>
        ) : (
          <section className="grid flex-1 grid-cols-1 items-start gap-gutter-lg lg:grid-cols-[1.85fr_1fr]">
            <div className="flex min-w-0 flex-col gap-gutter-md">
              <MemoryToolbar filters={filters} onChange={(patch) => setFilters((f) => ({ ...f, ...patch }))} />
              <div className="flex items-center justify-between px-1">
                <span className="font-label text-label-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  共 {filtered.length} 条记忆
                </span>
                <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">点击记忆查看详情 · 内容可编辑</span>
              </div>
              <div className="memory-scroll flex flex-col gap-gutter-sm pr-1 lg:max-h-[640px] lg:overflow-y-auto">
                {filtered.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-gutter-sm rounded border border-light-outline-variant bg-light-surface px-gutter-xl py-section text-center dark:border-dark-outline-variant dark:bg-dark-surface">
                    <Icon name="inbox" size={28} className="text-light-outline dark:text-dark-outline" />
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">当前筛选条件下暂无记忆</p>
                  </div>
                ) : (
                  filtered.map((item) => (
                    <MemoryListItem
                      key={item.id}
                      item={item}
                      selected={item.id === activeId}
                      dimmed={!enabled}
                      onSelect={() => setSelectedId(item.id)}
                      onEdit={() => setEditing(item)}
                      onDelete={() => setConfirm({ type: "single", id: item.id })}
                    />
                  ))
                )}
              </div>
            </div>

            {selected ? (
              <MemoryDetailPanel
                item={selected}
                onEdit={() => setEditing(selected)}
                onDelete={() => setConfirm({ type: "single", id: selected.id })}
              />
            ) : (
              <aside
                aria-label="记忆详情"
                className="flex min-h-[360px] flex-col items-center justify-center gap-gutter-sm rounded border border-light-outline-variant bg-light-surface p-gutter-xl text-center dark:border-dark-outline-variant dark:bg-dark-surface lg:sticky lg:top-gutter-lg"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-light-surface-container text-light-outline dark:bg-dark-surface-container dark:text-dark-outline">
                  <Icon name="psychology" size={22} />
                </span>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">选择一条记忆，查看详细信息</p>
              </aside>
            )}
          </section>
        )}
      </main>

      {editing && (
        <MemoryEditorModal item={editing} onClose={() => setEditing(null)} onSave={(text) => saveText(editing.id, text)} />
      )}

      {confirmBody && (
        <MemoryConfirmModal
          title={confirmBody.title}
          desc={confirmBody.desc}
          confirmText={confirmBody.confirmText}
          onCancel={() => setConfirm(null)}
          onConfirm={confirmBody.run}
        />
      )}
    </div>
  );
}
