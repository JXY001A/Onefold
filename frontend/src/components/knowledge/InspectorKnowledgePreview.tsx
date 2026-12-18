import { useCallback, useEffect, useState } from "react";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../context/ThemeContext";
import {
  discardKnowledgeVersion,
  fetchKnowledgePreview,
  knowledgeVersionRevision,
  previewAssetUrl,
  publishKnowledgeVersion,
  type KnowledgePreviewPayload,
} from "../../lib/knowledge";
import { useWorkspace } from "../../store/workspace";
import MarkdownContent from "../common/MarkdownContent";
import Button from "../ui/button";
import { FullscreenButton, FullscreenExitButton, fullscreenPanelClass, usePanelFullscreen } from "../ui/fullscreen";
import Icon from "../ui/Icon";
import ConfirmDialog from "./ConfirmDialog";
import { KnowledgeDetailSkeleton } from "./KnowledgeSkeleton";
import { FormatBadge, StatusBadge } from "./KnowledgeBits";

type ReviewControls = {
  index: number;
  total: number;
  hasNext: boolean;
  onPublished: () => void;
  onDiscarded: () => void;
};

type Props = {
  versionId: string;
  onClose: () => void;
  /** 重新打开同一版本 tab 时递增，强制刷新内容 */
  refreshKey?: number;
  /** 右侧待确认队列模式：发布/放弃后自动切到下一篇 */
  review?: ReviewControls;
};

/** 会话右侧知识页草稿预览：不离开会话即可查看、发布前检查、确认发布或放弃。 */
export default function InspectorKnowledgePreview({ versionId, onClose, refreshKey = 0, review }: Props) {
  const toast = useToast();
  const { fullscreen, toggle: toggleFullscreen, exit: exitFullscreen } = usePanelFullscreen();
  const { theme } = useTheme();
  const updateDraftStatus = useWorkspace((s) => s.updateKnowledgeDraftStatus);
  const [payload, setPayload] = useState<KnowledgePreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setConflict(null);
      const data = await fetchKnowledgePreview(versionId);
      setPayload(data);
      // 以最新版本状态同步会话里的草稿回执，避免发布/放弃后卡片仍停在“待确认”
      updateDraftStatus(data.version.id, data.version.status);
    } catch (exc) {
      setError((exc as Error).message);
    } finally {
      setLoading(false);
    }
  }, [versionId, updateDraftStatus]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load, refreshKey]);

  // 若在别的标签页完成了发布，回到当前页面时刷新预览状态，避免仍停留在待确认
  useEffect(() => {
    const reloadWhenVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", reloadWhenVisible);
    document.addEventListener("visibilitychange", reloadWhenVisible);
    return () => {
      window.removeEventListener("focus", reloadWhenVisible);
      document.removeEventListener("visibilitychange", reloadWhenVisible);
    };
  }, [load]);

  const doPublish = async () => {
    if (!payload) return;
    setBusy(true);
    try {
      const result = await publishKnowledgeVersion(payload.page.id, payload.version.id);
      updateDraftStatus(payload.version.id, "published");
      const syncText = result.sync_status === "ready" ? "RAG 索引已同步" : result.sync_status === "failed" ? "RAG 索引同步失败，可稍后重试" : "未进入 RAG 索引";
      toast.push(result.sync_status === "failed" ? "error" : "success", `已发布 v${payload.version.version_no}，${syncText}`);
      if (review) {
        review.onPublished();
        return;
      }
      await load();
    } catch (exc) {
      const message = (exc as Error).message;
      if (message.includes("旧版本") || message.includes("已更新") || message.includes("冲突")) setConflict(message);
      else toast.push("error", message);
    } finally {
      setBusy(false);
    }
  };

  const doDiscard = async () => {
    if (!payload) return;
    setConfirmDiscard(false);
    setBusy(true);
    try {
      await discardKnowledgeVersion(payload.page.id, payload.version.id);
      updateDraftStatus(payload.version.id, "discarded");
      toast.push("success", "已放弃待确认版本");
      if (review) {
        review.onDiscarded();
        return;
      }
      onClose();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !payload) {
    return (
      <div className="h-full overflow-y-auto">
        <KnowledgeDetailSkeleton />
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-gutter-sm p-gutter-lg text-center">
        <Icon name="error" size={28} className="text-light-warning-strong dark:text-dark-warning" />
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{error ?? "版本不存在或无权访问"}</p>
        <Button variant="secondary" size="sm" onClick={() => void load()}>重试</Button>
      </div>
    );
  }

  const { page, version, preflight, render } = payload;
  const isPending = version.status === "pending";
  const warnings = preflight.checks.filter((check) => check.level !== "ok");

  return (
    <div className={fullscreenPanelClass(fullscreen, "flex h-full min-h-0 flex-col")}>
      {fullscreen && <FullscreenExitButton onExit={exitFullscreen} />}
      {!fullscreen && (
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-light-outline-variant px-gutter-md py-2 dark:border-dark-outline-variant">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface" title={page.title}>
            {page.title}
          </span>
          <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">v{version.version_no}</span>
          <StatusBadge status={version.status} />
          <FormatBadge format={version.content_type} />
          <FullscreenButton fullscreen={fullscreen} onToggle={toggleFullscreen} />
          <Button variant="ghost" size="icon" onClick={() => void load()} aria-label="刷新预览" title="刷新预览" disabled={busy}>
            <Icon name="refresh" size={15} />
          </Button>
        </div>
        {version.change_summary && (
          <p className="line-clamp-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {version.change_summary}
          </p>
        )}
        {conflict && (
          <div className="rounded-sm bg-light-error/10 px-2 py-1.5 font-body text-label-sm text-light-error-strong dark:bg-dark-error/10 dark:text-dark-error">
            {conflict}
            <button type="button" onClick={() => void load()} className="ml-2 underline">重新加载</button>
          </div>
        )}
        {preflight.conflict && !conflict && (
          <div className="rounded-sm bg-light-error/10 px-2 py-1.5 font-body text-label-sm text-light-error-strong dark:bg-dark-error/10 dark:text-dark-error">
            页面已更新，当前预览基于旧版本，请重新生成后再确认。
          </div>
        )}
        {warnings.length > 0 && (
          <ul className="flex flex-col gap-0.5">
            {warnings.slice(0, 3).map((check, index) => (
              <li key={`${check.text}-${index}`} className="flex items-start gap-1 font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name={check.level === "error" ? "error" : "info"} size={13} className={check.level === "error" ? "mt-0.5 shrink-0 text-light-error-strong dark:text-dark-error" : "mt-0.5 shrink-0 text-light-warning-strong dark:text-dark-warning"} />
                <span>{check.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto bg-light-surface dark:bg-dark-surface">
        {render.content_type === "html" && render.html_entry_path ? (
          <iframe
            key={`${knowledgeVersionRevision(version)}-${theme}`}
            title={`${page.title} 预览`}
            src={`${previewAssetUrl(version.id, render.html_entry_path)}?v=${encodeURIComponent(knowledgeVersionRevision(version))}&theme=${theme}`}
            sandbox="allow-scripts allow-forms allow-modals allow-downloads"
            className="h-full min-h-[320px] w-full border-0 bg-light-surface dark:bg-dark-surface"
          />
        ) : render.markdown_content ? (
          <div className="chat-report p-gutter-md font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
            <MarkdownContent content={render.markdown_content} />
          </div>
        ) : (
          <div className="p-gutter-md font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">没有可预览的内容。</div>
        )}
      </div>

      {!fullscreen && (
      <div
        className={`flex shrink-0 flex-col gap-2 border-t px-gutter-md py-3 ${
          isPending
            ? "border-light-primary/40 bg-light-primary-container/70 dark:border-dark-primary/45 dark:bg-dark-primary-container/55"
            : "border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface"
        }`}
      >
        {isPending ? (
          <>
            <div className="flex items-start gap-2">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary">
                <Icon name="priority_high" size={14} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-label text-label-md font-medium text-light-on-surface dark:text-dark-on-surface">
                  v{version.version_no} 待确认发布
                </p>
                <p className="font-body text-label-xs leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {review
                    ? `队列第 ${review.index + 1}/${review.total} 篇 · 确认发布前不会更新线上内容与 RAG`
                    : "确认发布前不会更新线上内容与 RAG"}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-gutter-sm">
              <Button
                variant="ghost"
                size="sm"
                className="text-light-error-strong hover:!bg-light-error/10 dark:text-dark-error dark:hover:!bg-dark-error/10"
                disabled={busy}
                onClick={() => setConfirmDiscard(true)}
              >
                放弃
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="!font-medium shadow-sm"
                disabled={busy || !preflight.can_publish || Boolean(conflict) || preflight.conflict}
                onClick={() => void doPublish()}
              >
                <span className="flex items-center gap-1.5">
                  <Icon name="check" size={16} />
                  {busy ? "发布中…" : review && review.hasNext ? "确认并下一篇" : "确认发布"}
                </span>
              </Button>
            </div>
          </>
        ) : (
          <span className="min-w-0 flex-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {version.status === "published" ? "当前线上版本" : version.status === "discarded" ? "已放弃的版本" : "历史版本"}
          </span>
        )}
      </div>
      )}

      <ConfirmDialog
        open={confirmDiscard}
        title="放弃待确认版本"
        desc="放弃后该版本不再可发布，线上内容与 RAG 索引保持不变。"
        confirmText="放弃"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => void doDiscard()}
      />
    </div>
  );
}
