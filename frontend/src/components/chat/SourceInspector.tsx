import { useEffect } from "react";
import type { CSSProperties } from "react";
import { useToast } from "../../context/ToastContext";
import { fetchKnowledgeEditBatch, listKnowledgeEditBatches } from "../../lib/knowledge";
import { fileIcon } from "../../lib/files";
import { useInspectorWidth } from "../../hooks/useInspectorWidth";
import {
  clearSavedKnowledgeReview,
  readSavedKnowledgeReview,
  useWorkspace,
  type KnowledgeReviewItem,
  type KnowledgeReviewScope,
} from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import InspectorResizeHandle from "./InspectorResizeHandle";
import InspectorContext from "./context/InspectorContext";
import InspectorFilePreview from "./InspectorFilePreview";
import InspectorKnowledgePreview from "../knowledge/InspectorKnowledgePreview";

/** 右侧检查器：固定「上下文洞察」+ 按需打开的文件预览 tab。 */
type Props = {
  refreshKey?: number;
  onJumpTurn?: (target: { runId?: string; turnNo?: number }) => void;
};

/** 批次条目转成右侧队列项。 */
function toReviewItem(item: {
  page_id: string;
  version_id: string;
  title: string;
  status: string;
}): KnowledgeReviewItem {
  return { versionId: item.version_id, pageId: item.page_id, title: item.title, status: item.status };
}

export default function SourceInspector({ refreshKey = 0, onJumpTurn }: Props) {
  const toast = useToast();
  const expanded = useWorkspace((s) => s.inspectorExpanded);
  const activeId = useWorkspace((s) => s.activeId);
  const setInspectorOpen = useWorkspace((s) => s.setInspectorOpen);
  const toggleExpanded = useWorkspace((s) => s.toggleExpanded);
  const files = useWorkspace((s) => s.inspectorFiles);
  const activeFileId = useWorkspace((s) => s.activeFileId);
  const setActiveFile = useWorkspace((s) => s.setActiveFile);
  const closeFile = useWorkspace((s) => s.closeFile);
  const knowledgeTabs = useWorkspace((s) => s.inspectorKnowledge);
  const activeKnowledgeId = useWorkspace((s) => s.activeKnowledgeId);
  const setActiveKnowledge = useWorkspace((s) => s.setActiveKnowledge);
  const closeKnowledgePreview = useWorkspace((s) => s.closeKnowledgePreview);
  const knowledgeReview = useWorkspace((s) => s.knowledgeReview);
  const openKnowledgeReview = useWorkspace((s) => s.openKnowledgeReview);
  const closeKnowledgeReview = useWorkspace((s) => s.closeKnowledgeReview);
  const setReviewActive = useWorkspace((s) => s.setReviewActive);
  const openKnowledgePreview = useWorkspace((s) => s.openKnowledgePreview);

  const activeFile = files.find((f) => f.id === activeFileId) ?? null;
  const activeKnowledge = knowledgeTabs.find((item) => item.versionId === activeKnowledgeId) ?? null;
  const reviewItems = knowledgeReview?.items ?? [];
  const pendingReviewItems = reviewItems.filter((item) => item.status === "pending");
  const activeReviewItem = knowledgeReview
    ? (pendingReviewItems.find((item) => item.versionId === knowledgeReview.activeVersionId) ??
      reviewItems.find((item) => item.versionId === knowledgeReview.activeVersionId) ??
      pendingReviewItems[0] ??
      null)
    : null;
  const reviewActive = Boolean(knowledgeReview && activeReviewItem);
  const contextActive = !activeFile && !activeKnowledge && !reviewActive;
  const { width, dragging, onPointerDown, onPointerMove, onPointerUp, reset, resizeBy } =
    useInspectorWidth(expanded);
  const wide = expanded || width >= 480;

  // 刷新后按 localStorage 中的批次/会话恢复右侧待确认队列
  useEffect(() => {
    if (!activeId || knowledgeReview) return;
    const saved = readSavedKnowledgeReview();
    if (!saved || saved.conversationId !== activeId) return;
    let cancelled = false;
    const restore = async () => {
      try {
        if (saved.scope === "conversation") {
          const batches = await listKnowledgeEditBatches(activeId);
          const pending = batches.flatMap((batch) =>
            batch.items.filter((item) => item.status === "pending").map(toReviewItem),
          );
          if (cancelled) return;
          if (pending.length > 0) {
            const focus = pending.find((item) => item.versionId === saved.versionId) ?? pending[0];
            openKnowledgeReview(saved.batchId, pending, focus.versionId, activeId, "conversation");
          } else {
            clearSavedKnowledgeReview();
          }
          return;
        }
        const batch = await fetchKnowledgeEditBatch(saved.batchId, activeId);
        const pending = batch.items.filter((item) => item.status === "pending").map(toReviewItem);
        if (cancelled) return;
        if (pending.length > 0) {
          const focus = pending.find((item) => item.versionId === saved.versionId) ?? pending[0];
          openKnowledgeReview(batch.batch_id, pending, focus.versionId, activeId, "batch");
        } else {
          clearSavedKnowledgeReview();
        }
      } catch {
        if (!cancelled) clearSavedKnowledgeReview();
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, [activeId, knowledgeReview, openKnowledgeReview]);

  const advanceReview = (processedVersionId: string) => {
    const current = useWorkspace.getState().knowledgeReview;
    if (!current) return;
    const currentItem = current.items.find((item) => item.versionId === processedVersionId);
    const currentIndex = current.items.findIndex((item) => item.versionId === processedVersionId);
    const ordered = [
      ...current.items.slice(currentIndex + 1),
      ...current.items.slice(0, Math.max(0, currentIndex)),
    ];
    const next = ordered.find(
      (item) => item.versionId !== processedVersionId && item.status === "pending",
    );
    if (next) {
      setReviewActive(next.versionId);
      return;
    }
    closeKnowledgeReview();
    if (currentItem) {
      openKnowledgePreview({
        versionId: currentItem.versionId,
        pageId: currentItem.pageId,
        title: currentItem.title,
      });
    }
  };

  const moveReview = (step: 1 | -1) => {
    if (!knowledgeReview || pendingReviewItems.length <= 1 || !activeReviewItem) return;
    const currentIndex = pendingReviewItems.findIndex((item) => item.versionId === activeReviewItem.versionId);
    const base = currentIndex < 0 ? 0 : currentIndex;
    const nextIndex = (base + step + pendingReviewItems.length) % pendingReviewItems.length;
    setReviewActive(pendingReviewItems[nextIndex].versionId);
  };

  const switchReviewScope = async (scope: KnowledgeReviewScope) => {
    if (!knowledgeReview || knowledgeReview.scope === scope) return;
    try {
      if (scope === "batch") {
        const batch = await fetchKnowledgeEditBatch(knowledgeReview.batchId, activeId);
        const pending = batch.items.filter((item) => item.status === "pending").map(toReviewItem);
        if (pending.length === 0) {
          toast.push("success", "该批次已没有待确认草稿");
          return;
        }
        openKnowledgeReview(batch.batch_id, pending, pending[0].versionId, activeId, "batch");
        return;
      }
      if (!activeId) return;
      const batches = await listKnowledgeEditBatches(activeId);
      const seen = new Set<string>();
      const pending: KnowledgeReviewItem[] = [];
      batches.forEach((batch) => {
        batch.items.forEach((item) => {
          if (item.status !== "pending" || seen.has(item.version_id)) return;
          seen.add(item.version_id);
          pending.push(toReviewItem(item));
        });
      });
      if (pending.length === 0) {
        toast.push("success", "当前会话没有待确认草稿");
        return;
      }
      openKnowledgeReview(knowledgeReview.batchId, pending, pending[0].versionId, activeId, "conversation");
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    }
  };

  const activePendingIndex = activeReviewItem
    ? Math.max(0, pendingReviewItems.findIndex((item) => item.versionId === activeReviewItem.versionId))
    : 0;

  return (
    <aside
      style={{ "--inspector-width": `${width}px` } as CSSProperties}
      className={`relative flex w-full shrink-0 flex-col border-t border-light-outline-variant bg-light-surface-container-low animate-drawer-in dark:border-dark-outline-variant dark:bg-dark-surface-container-low lg:h-full lg:w-[var(--inspector-width)] lg:border-l lg:border-t-0 ${
        dragging ? "" : "transition-[width] duration-200 ease-out motion-reduce:transition-none"
      }`}
    >
      <InspectorResizeHandle
        width={width}
        dragging={dragging}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onReset={reset}
        onResizeBy={resizeBy}
      />
      <header className="flex h-11 shrink-0 items-stretch border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              if (knowledgeReview) closeKnowledgeReview();
              setActiveFile(null);
            }}
            className={`flex shrink-0 items-center border-b-2 border-r border-light-outline-variant px-3 font-label text-label-md transition-colors dark:border-dark-outline-variant ${
              contextActive
                ? "border-b-light-primary text-light-on-surface dark:border-b-dark-primary dark:text-dark-on-surface"
                : "border-b-transparent text-light-on-surface-variant hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:text-dark-on-surface"
            }`}
          >
            上下文洞察
          </button>
          {reviewActive && knowledgeReview && activeReviewItem && (
            <div className="flex h-full shrink-0 items-center border-b-2 border-b-light-primary border-r border-light-outline-variant bg-light-surface text-light-on-surface dark:border-b-dark-primary dark:border-r-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface">
              <button
                type="button"
                onClick={() => setReviewActive(activeReviewItem.versionId)}
                title={`待确认 ${pendingReviewItems.length} 篇`}
                className="flex h-full min-w-0 items-center gap-1 pl-2 pr-1 font-label text-label-sm"
              >
                <Icon name="pending_actions" size={14} className="shrink-0 text-light-warning-strong dark:text-dark-warning" />
                <span className="max-w-[140px] truncate">{activeReviewItem.title}</span>
                {pendingReviewItems.length > 1 && (
                  <span className="shrink-0 font-label text-label-xs text-light-warning-strong dark:text-dark-warning">
                    {pendingReviewItems.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={closeKnowledgeReview}
                aria-label="关闭待确认队列"
                className="mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          )}
          {knowledgeTabs.map((tab) => {
            const active = tab.versionId === activeKnowledgeId;
            return (
              <div
                key={`knowledge-${tab.versionId}`}
                className={`flex h-full shrink-0 items-center border-b-2 border-r border-light-outline-variant dark:border-dark-outline-variant ${
                  active
                    ? "border-b-light-primary bg-light-surface text-light-on-surface dark:border-b-dark-primary dark:bg-dark-surface dark:text-dark-on-surface"
                    : "border-b-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveKnowledge(tab.versionId)}
                  className="flex h-full min-w-0 items-center gap-1 pl-2 pr-1 font-label text-label-sm hover:text-light-on-surface dark:hover:text-dark-on-surface"
                >
                  <Icon name="auto_stories" size={14} className="shrink-0" />
                  <span className="max-w-[140px] truncate">{tab.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => closeKnowledgePreview(tab.versionId)}
                  aria-label={`关闭 ${tab.title}`}
                  className="mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            );
          })}
          {files.map((file) => {
            const active = file.id === activeFileId;
            return (
              <div
                key={file.id}
                className={`flex h-full shrink-0 items-center border-b-2 border-r border-light-outline-variant dark:border-dark-outline-variant ${
                  active
                    ? "border-b-light-primary bg-light-surface text-light-on-surface dark:border-b-dark-primary dark:bg-dark-surface dark:text-dark-on-surface"
                    : "border-b-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveFile(file.id)}
                  className="flex h-full min-w-0 items-center gap-1 pl-2 pr-1 font-label text-label-sm hover:text-light-on-surface dark:hover:text-dark-on-surface"
                >
                  <Icon name={fileIcon(file.mime)} size={14} className="shrink-0" />
                  <span className="max-w-[140px] truncate">{file.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => closeFile(file.id)}
                  aria-label={`关闭 ${file.name}`}
                  className="mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            );
          })}
        </div>
        {wide ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setInspectorOpen(false)}
            aria-label="关闭检查器"
            title="关闭检查器"
            className="mx-1 shrink-0 self-center text-light-outline dark:text-dark-outline"
          >
            <Icon name="close" size={16} />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleExpanded}
            aria-label="展开检查器"
            title="展开检查器"
            className="mx-1 shrink-0 self-center text-light-outline dark:text-dark-outline"
          >
            <Icon name="open_in_full" size={16} />
          </Button>
        )}
      </header>
      {/* 上下文洞察常驻挂载，只做显隐切换，避免切 tab 时丢失状态并重新请求快照 */}
      <div className={activeFile || activeKnowledge || reviewActive ? "hidden" : "min-h-0 flex-1 overflow-y-auto p-gutter-md"}>
        <InspectorContext conversationId={activeId} refreshKey={refreshKey} onJumpTurn={onJumpTurn} />
      </div>
      {reviewActive && knowledgeReview && activeReviewItem && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex shrink-0 flex-col gap-1.5 border-b border-light-outline-variant bg-light-surface px-gutter-md py-2 dark:border-dark-outline-variant dark:bg-dark-surface">
            <div className="flex flex-wrap items-center gap-1.5">
              <Icon name="pending_actions" size={15} className="shrink-0 text-light-warning-strong dark:text-dark-warning" />
              <span className="font-label text-label-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                待确认 {pendingReviewItems.length}
              </span>
              <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">
                共 {reviewItems.length} 篇
              </span>
              <div className="ml-auto flex items-center gap-1">
                <Button
                  variant={knowledgeReview.scope === "batch" ? "secondary" : "ghost"}
                  size="xs"
                  onClick={() => void switchReviewScope("batch")}
                >
                  本批次
                </Button>
                <Button
                  variant={knowledgeReview.scope === "conversation" ? "secondary" : "ghost"}
                  size="xs"
                  onClick={() => void switchReviewScope("conversation")}
                >
                  会话全部
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="上一篇待确认"
                  title="上一篇"
                  disabled={pendingReviewItems.length <= 1}
                  onClick={() => moveReview(-1)}
                >
                  <Icon name="chevron_left" size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="下一篇待确认"
                  title="下一篇"
                  disabled={pendingReviewItems.length <= 1}
                  onClick={() => moveReview(1)}
                >
                  <Icon name="chevron_right" size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="关闭待确认队列"
                  title="关闭队列"
                  onClick={closeKnowledgeReview}
                >
                  <Icon name="close" size={15} />
                </Button>
              </div>
            </div>
            {pendingReviewItems.length > 1 && (
              <div className="flex gap-1 overflow-x-auto pb-0.5">
                {pendingReviewItems.map((item) => (
                  <Button
                    key={item.versionId}
                    variant={item.versionId === activeReviewItem.versionId ? "primary" : "secondary"}
                    size="xs"
                    className="max-w-[180px] shrink-0"
                    onClick={() => setReviewActive(item.versionId)}
                    title={item.title}
                  >
                    <span className="truncate">{item.title}</span>
                  </Button>
                ))}
              </div>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <InspectorKnowledgePreview
              key={`review-${activeReviewItem.versionId}`}
              versionId={activeReviewItem.versionId}
              onClose={closeKnowledgeReview}
              review={{
                index: activePendingIndex,
                total: Math.max(pendingReviewItems.length, 1),
                hasNext: pendingReviewItems.some((item) => item.versionId !== activeReviewItem.versionId),
                onPublished: () => advanceReview(activeReviewItem.versionId),
                onDiscarded: () => advanceReview(activeReviewItem.versionId),
              }}
            />
          </div>
        </div>
      )}
      {activeFile && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <InspectorFilePreview file={activeFile} />
        </div>
      )}
      {activeKnowledge && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <InspectorKnowledgePreview
            key={`single-${activeKnowledge.versionId}`}
            versionId={activeKnowledge.versionId}
            refreshKey={activeKnowledge.nonce}
            onClose={() => closeKnowledgePreview(activeKnowledge.versionId)}
          />
        </div>
      )}
    </aside>
  );
}
