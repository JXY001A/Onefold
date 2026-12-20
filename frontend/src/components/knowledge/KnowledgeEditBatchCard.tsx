import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "../../context/ToastContext";
import {
  STATUS_LABEL,
  discardKnowledgeEditBatch,
  fetchKnowledgeEditBatch,
  publishKnowledgeEditBatch,
  type KnowledgeEditBatch,
  type KnowledgeEditBatchActionResponse,
  type KnowledgeEditBatchItem,
} from "../../lib/knowledge";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import { Badge } from "../ui/kit";
import Icon from "../ui/Icon";
import KnowledgeBatchDialog from "./KnowledgeBatchDialog";

type Props = {
  batchId: string;
  conversationId?: string | null;
  initialItems: KnowledgeEditBatchItem[];
};

const COUNT_LABEL: Record<string, string> = {
  pending: "待确认",
  published: "已发布",
  discarded: "已放弃",
  superseded: "已替代",
};

function makeCounts(items: KnowledgeEditBatchItem[]): Record<string, number> {
  const counts: Record<string, number> = { total: items.length, pending: 0, published: 0, discarded: 0, superseded: 0 };
  items.forEach((item) => {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
  });
  return counts;
}

function sortItems(items: KnowledgeEditBatchItem[]): KnowledgeEditBatchItem[] {
  const order: Record<string, number> = { pending: 0, published: 1, discarded: 2, superseded: 3 };
  return [...items].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
}

/** 一次 Agent Run 修改多篇知识页时的批次汇总卡：状态以后端批次接口为准。 */
export default function KnowledgeEditBatchCard({ batchId, conversationId, initialItems }: Props) {
  const toast = useToast();
  const activeId = useWorkspace((s) => s.activeId);
  const knowledgeRevision = useWorkspace((s) => s.knowledgeRevision);
  const openKnowledgePreview = useWorkspace((s) => s.openKnowledgePreview);
  const openKnowledgeReview = useWorkspace((s) => s.openKnowledgeReview);
  const updateDraftStatus = useWorkspace((s) => s.updateKnowledgeDraftStatus);
  const [batch, setBatch] = useState<KnowledgeEditBatch | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [dialog, setDialog] = useState<"publish" | "discard" | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [lastResult, setLastResult] = useState<KnowledgeEditBatchActionResponse | null>(null);

  const fallbackBatch = useMemo<KnowledgeEditBatch>(
    () => ({
      batch_id: batchId,
      conversation_id: conversationId ?? null,
      counts: makeCounts(initialItems),
      items: initialItems,
    }),
    [batchId, conversationId, initialItems],
  );
  const displayBatch = batch ?? fallbackBatch;
  const sortedItems = useMemo(() => sortItems(displayBatch.items), [displayBatch.items]);
  const pendingItems = useMemo(() => sortedItems.filter((item) => item.status === "pending"), [sortedItems]);
  const visibleItems = expanded ? sortedItems : sortedItems.slice(0, 5);
  const hiddenCount = sortedItems.length - visibleItems.length;

  const refresh = useCallback(async () => {
    try {
      const data = await fetchKnowledgeEditBatch(batchId, conversationId ?? activeId ?? null);
      setBatch(data);
      setStale(false);
    } catch (exc) {
      // 同一 pending 版本被后续 Run 接管后会归属新批次：旧卡片明确提示，不再保留过期回退状态
      if ((exc as Error).message.includes("修改批次不存在")) {
        setBatch({
          batch_id: batchId,
          conversation_id: conversationId ?? null,
          counts: { total: 0, pending: 0, published: 0, discarded: 0, superseded: 0 },
          items: [],
        });
        setStale(true);
      }
      // 其他错误（网络抖动等）保留现有/回退数据，避免整张卡片消失
    }
  }, [batchId, conversationId, activeId]);

  useEffect(() => {
    void refresh();
  }, [refresh, knowledgeRevision]);

  if (stale) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-light-outline-variant bg-light-surface-container-low p-3 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
        <Icon name="history" size={16} className="shrink-0 text-light-outline dark:text-dark-outline" />
        <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          本批次草稿已被后续修改更新，请以最新消息中的批次卡片为准。
        </p>
      </div>
    );
  }

  const openQueue = (focusVersionId?: string) => {
    if (pendingItems.length === 0) {
      if (focusVersionId) {
        const target = sortedItems.find((item) => item.version_id === focusVersionId);
        if (target) openKnowledgePreview({ versionId: target.version_id, pageId: target.page_id, title: target.title });
      }
      return;
    }
    const active = pendingItems.find((item) => item.version_id === focusVersionId) ?? pendingItems[0];
    openKnowledgeReview(
      batchId,
      pendingItems.map((item) => ({
        versionId: item.version_id,
        pageId: item.page_id,
        title: item.title,
        status: item.status,
      })),
      active.version_id,
      conversationId ?? activeId ?? null,
    );
  };

  const openItem = (item: KnowledgeEditBatchItem) => {
    if (item.status === "pending") {
      openQueue(item.version_id);
      return;
    }
    openKnowledgePreview({ versionId: item.version_id, pageId: item.page_id, title: item.title });
  };

  const handleAction = async () => {
    if (!dialog || pendingItems.length === 0) return;
    setBusy(true);
    try {
      const payload = pendingItems.map((item) => ({ page_id: item.page_id, version_id: item.version_id }));
      const result = dialog === "publish"
        ? await publishKnowledgeEditBatch(batchId, payload, true)
        : await discardKnowledgeEditBatch(batchId, payload);
      setLastResult(result);
      setDialog(null);
      result.results.forEach((entry) => {
        if (entry.status === "published" || entry.status === "discarded") {
          updateDraftStatus(entry.version_id, entry.status);
        }
      });
      const { knowledgeReview, closeKnowledgeReview } = useWorkspace.getState();
      if (
        knowledgeReview &&
        !knowledgeReview.items.some((item) => item.status === "pending")
      ) {
        closeKnowledgeReview();
      }
      const succeeded = dialog === "publish" ? (result.counts.published ?? 0) : (result.counts.discarded ?? 0);
      const failed = (result.counts.failed ?? 0) + (result.counts.needs_confirmation ?? 0);
      if (dialog === "publish") {
        toast.push(failed > 0 ? "error" : "success", failed > 0 ? `已发布 ${succeeded} 篇，${failed} 篇未发布` : `已批量发布 ${succeeded} 篇知识页`);
      } else {
        toast.push(failed > 0 ? "error" : "success", failed > 0 ? `已放弃 ${succeeded} 篇，${failed} 篇未处理` : `已放弃 ${succeeded} 篇草稿`);
      }
      await refresh();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pendingCount = displayBatch.counts.pending ?? pendingItems.length;
  const publishedCount = displayBatch.counts.published ?? 0;
  const discardedCount = displayBatch.counts.discarded ?? 0;
  const supersededCount = displayBatch.counts.superseded ?? 0;
  const total = displayBatch.items.length || displayBatch.counts.total || initialItems.length;
  const failedResults = lastResult?.results.filter(
    (item) => item.status === "failed" || item.status === "needs_confirmation",
  ) ?? [];

  return (
    <div className="flex flex-col gap-2.5 rounded-md border border-light-primary/35 bg-light-primary-container/25 p-3 dark:border-dark-primary/35 dark:bg-dark-primary-container/25">
      <div className="flex flex-wrap items-center gap-1.5">
        <Icon name="library_books" size={16} className="text-light-primary dark:text-dark-primary" />
        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">知识页批量修改</span>
        <span className="min-w-0 flex-1 font-label text-label-md font-medium text-light-on-surface dark:text-dark-on-surface">
          共 {total} 篇
        </span>
        {pendingCount > 0 && <Badge tone="warning">待确认 {pendingCount}</Badge>}
        {publishedCount > 0 && <Badge tone="primary">已发布 {publishedCount}</Badge>}
        {discardedCount > 0 && <Badge>已放弃 {discardedCount}</Badge>}
        {supersededCount > 0 && <Badge>{COUNT_LABEL.superseded} {supersededCount}</Badge>}
      </div>

      <ul className="flex flex-col gap-1 rounded-sm border border-light-outline-variant/70 bg-light-surface/60 p-1.5 dark:border-dark-outline-variant/70 dark:bg-dark-surface/40">
        {visibleItems.map((item) => {
          const tone = item.status === "pending" ? "warning" : item.status === "published" ? "primary" : "neutral";
          return (
            <li key={item.version_id} className="flex flex-col">
              <div className="flex">
                <Button
                  variant="ghost"
                  size="xs"
                  className="!h-6 w-full justify-start gap-2 !px-2 !py-0 text-left"
                  onClick={() => openItem(item)}
                  title={item.status === "pending" ? "打开待确认队列预览" : "查看版本内容"}
                >
                  <Icon
                    name={item.format === "html" ? "language" : "description"}
                    size={14}
                    className="shrink-0 text-light-outline dark:text-dark-outline"
                  />
                  <span className="min-w-0 flex-1 truncate font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    {item.title}
                  </span>
                  <Badge tone={tone}>{STATUS_LABEL[item.status] ?? item.status}</Badge>
                </Button>
              </div>
              {item.change_summary && (
                <p className="truncate pl-7 pr-2 pb-1 pt-0.5 font-body text-label-xs leading-4 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {item.change_summary}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {hiddenCount > 0 && !expanded && (
        <Button variant="text" size="xs" className="self-start px-0 text-light-primary dark:text-dark-primary" onClick={() => setExpanded(true)}>
          展开全部 {sortedItems.length} 篇
        </Button>
      )}
      {expanded && sortedItems.length > 5 && (
        <Button variant="text" size="xs" className="self-start px-0 text-light-primary dark:text-dark-primary" onClick={() => setExpanded(false)}>
          收起
        </Button>
      )}

      {(pendingCount > 0 || lastResult) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {pendingCount > 0 && (
            <>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => openQueue()}>
                <Icon name="visibility" size={14} />
                查看待确认
              </Button>
              <Button variant="primary" size="sm" className="!font-medium" disabled={busy} onClick={() => setDialog("publish")}>
                <Icon name="done_all" size={14} />
                批量发布
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                className="text-light-error-strong hover:!bg-light-error/10 dark:text-dark-error dark:hover:!bg-dark-error/10"
                onClick={() => setDialog("discard")}
              >
                全部放弃
              </Button>
            </>
          )}
        </div>
      )}

      {lastResult && failedResults.length > 0 && (
        <div className="flex flex-col gap-1 rounded-sm border border-light-error/30 bg-light-error/5 p-2 dark:border-dark-error/30 dark:bg-dark-error/5">
          <p className="font-label text-label-xs text-light-error-strong dark:text-dark-error">
            本次有 {failedResults.length} 篇未处理成功，其余已完成：
          </p>
          <ul className="flex flex-col gap-0.5">
            {failedResults.map((item) => (
              <li key={item.version_id} className="font-body text-label-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {item.title || item.page_id}：{item.error || "需要再次确认提醒项"}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pendingCount === 0 && !lastResult && (
        <p className="font-label text-label-xs text-light-outline dark:text-dark-outline">
          本批次草稿均已处理，可点击条目查看版本内容。
        </p>
      )}

      <KnowledgeBatchDialog
        open={dialog !== null}
        mode={dialog ?? "publish"}
        items={pendingItems}
        busy={busy}
        onCancel={() => !busy && setDialog(null)}
        onConfirm={() => void handleAction()}
      />
    </div>
  );
}
