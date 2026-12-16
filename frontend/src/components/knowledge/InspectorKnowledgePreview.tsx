import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../context/ThemeContext";
import {
  discardKnowledgeVersion,
  fetchKnowledgePreview,
  previewAssetUrl,
  publishKnowledgeVersion,
  type KnowledgePreviewPayload,
} from "../../lib/knowledge";
import { useWorkspace } from "../../store/workspace";
import MarkdownContent from "../common/MarkdownContent";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import ConfirmDialog from "./ConfirmDialog";
import { FormatBadge, StatusBadge } from "./KnowledgeBits";

type Props = {
  versionId: string;
  onClose: () => void;
};

/** 会话右侧知识页草稿预览：不离开会话即可查看、发布前检查、确认发布或放弃。 */
export default function InspectorKnowledgePreview({ versionId, onClose }: Props) {
  const toast = useToast();
  const { theme } = useTheme();
  const updateDraftStatus = useWorkspace((s) => s.updateKnowledgeDraftStatus);
  const [payload, setPayload] = useState<KnowledgePreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setConflict(null);
      setPayload(await fetchKnowledgePreview(versionId));
    } catch (exc) {
      setError((exc as Error).message);
    } finally {
      setLoading(false);
    }
  }, [versionId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const doPublish = async () => {
    if (!payload) return;
    setConfirmPublish(false);
    setBusy(true);
    try {
      const result = await publishKnowledgeVersion(payload.page.id, payload.version.id);
      updateDraftStatus(payload.version.id, "published");
      const syncText = result.sync_status === "ready" ? "RAG 索引已同步" : result.sync_status === "failed" ? "RAG 索引同步失败，可稍后重试" : "未进入 RAG 索引";
      toast.push(result.sync_status === "failed" ? "error" : "success", `已发布 v${payload.version.version_no}，${syncText}`);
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
      onClose();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !payload) {
    return (
      <div className="flex h-full items-center justify-center p-gutter-md font-label text-label-sm text-light-outline dark:text-dark-outline">
        正在加载预览…
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-gutter-sm p-gutter-lg text-center">
        <Icon name="error" size={28} className="text-light-warning dark:text-dark-warning" />
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{error ?? "版本不存在或无权访问"}</p>
        <Button variant="secondary" size="sm" onClick={() => void load()}>重试</Button>
      </div>
    );
  }

  const { page, version, preflight, render } = payload;
  const isPending = version.status === "pending";
  const warnings = preflight.checks.filter((check) => check.level !== "ok");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-light-outline-variant px-gutter-md py-2 dark:border-dark-outline-variant">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface" title={page.title}>
            {page.title}
          </span>
          <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">v{version.version_no}</span>
          <StatusBadge status={version.status} />
          <FormatBadge format={version.content_type} />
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
          <div className="rounded-sm bg-light-error/10 px-2 py-1.5 font-body text-label-sm text-light-error dark:bg-dark-error/10 dark:text-dark-error">
            {conflict}
            <button type="button" onClick={() => void load()} className="ml-2 underline">重新加载</button>
          </div>
        )}
        {preflight.conflict && !conflict && (
          <div className="rounded-sm bg-light-error/10 px-2 py-1.5 font-body text-label-sm text-light-error dark:bg-dark-error/10 dark:text-dark-error">
            页面已更新，当前预览基于旧版本，请重新生成后再确认。
          </div>
        )}
        {warnings.length > 0 && (
          <ul className="flex flex-col gap-0.5">
            {warnings.slice(0, 3).map((check, index) => (
              <li key={`${check.text}-${index}`} className="flex items-start gap-1 font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name={check.level === "error" ? "error" : "info"} size={13} className={check.level === "error" ? "mt-0.5 shrink-0 text-light-error dark:text-dark-error" : "mt-0.5 shrink-0 text-light-warning dark:text-dark-warning"} />
                <span>{check.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-light-surface dark:bg-dark-surface">
        {render.content_type === "html" && render.html_entry_path ? (
          <iframe
            key={`${version.id}-${theme}`}
            title={`${page.title} 预览`}
            src={`${previewAssetUrl(version.id, render.html_entry_path)}?v=${version.id}&theme=${theme}`}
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

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-light-outline-variant bg-light-surface px-gutter-md py-2 dark:border-dark-outline-variant dark:bg-dark-surface">
        {isPending ? (
          <>
            <span className="min-w-0 flex-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
              确认发布前不会更新线上内容与 RAG
            </span>
            <Button variant="ghost" size="xs" className="text-light-error dark:text-dark-error" disabled={busy} onClick={() => setConfirmDiscard(true)}>
              放弃
            </Button>
            <Button variant="primary" size="xs" disabled={busy || !preflight.can_publish || Boolean(conflict) || preflight.conflict} onClick={() => setConfirmPublish(true)}>
              <span className="flex items-center gap-1"><Icon name="check" size={14} />确认发布</span>
            </Button>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {version.status === "published" ? "当前线上版本" : version.status === "discarded" ? "已放弃的版本" : "历史版本"}
            </span>
            <Link
              to={`/knowledge?page=${page.id}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center rounded-sm border border-light-outline-variant px-2 py-1 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
            >
              打开阅读页
            </Link>
          </>
        )}
        <Link
          to={`/knowledge/preview/${version.id}?from=chat`}
          target="_blank"
          rel="noreferrer"
          title="在新标签页打开全屏预览（视口切换）"
          aria-label="在新标签页打开全屏预览"
          className="inline-flex items-center justify-center rounded-sm p-1 text-light-outline hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
        >
          <Icon name="open_in_full" size={15} />
        </Link>
      </div>

      <ConfirmDialog
        open={confirmPublish}
        title="确认保存并发布"
        desc={`发布后将更新「${page.title}」的线上阅读内容，并同步 v${version.version_no} 到 RAG 索引。`}
        confirmText="确认发布"
        danger={false}
        onCancel={() => setConfirmPublish(false)}
        onConfirm={() => void doPublish()}
      />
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
