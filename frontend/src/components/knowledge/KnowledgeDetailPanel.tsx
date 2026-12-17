import { useCallback, useEffect, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useMinimumLoading } from "../../hooks/useMinimumLoading";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../context/ThemeContext";
import {
  archiveKnowledgePage,
  createKnowledgeShare,
  createKnowledgeVersion,
  deleteKnowledgePage,
  fetchKnowledgePage,
  knowledgeDownloadUrl,
  pageAssetUrl,
  publishPublicKnowledgePage,
  restoreKnowledgePage,
  syncPublicKnowledgePage,
  unpublishPublicKnowledgePage,
  updateKnowledgePage,
  type KnowledgePageDetail,
  type KnowledgeScope,
  type KnowledgeVersion,
} from "../../lib/knowledge";
import { copyText } from "../../lib/clipboard";
import { canUseAdmin } from "../../lib/roles";
import MarkdownContent from "../common/MarkdownContent";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { Card, EmptyText } from "../ui/kit";
import { TextInput } from "../ui/form";
import ConfirmDialog from "./ConfirmDialog";
import MetaEditDialog from "./MetaEditDialog";
import MarkdownEditor from "./MarkdownEditor";
import VersionHistoryDialog from "./VersionHistoryDialog";
import { FormatBadge, IndexStatusBadge, StatusBadge } from "./KnowledgeBits";
import { KnowledgeDetailSkeleton } from "./KnowledgeSkeleton";

type Props = {
  pageId: string;
  scope?: KnowledgeScope;
  focusAnchor?: string | null;
  onClose?: () => void;
  onChanged?: () => void;
  onDeleted?: (pageId: string) => void;
};

/** 知识库内嵌预览面板：个人页可编辑管理，公共页只读预览。 */
export default function KnowledgeDetailPanel({ pageId, scope = "personal", focusAnchor, onClose, onChanged, onDeleted }: Props) {
  const { me } = useAuth();
  const isAdmin = canUseAdmin(me?.role);
  const toast = useToast();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const [page, setPage] = useState<KnowledgePageDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [metaOpen, setMetaOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editContent, setEditContent] = useState("");
  const [editSummary, setEditSummary] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPublicPublish, setConfirmPublicPublish] = useState(false);
  const [confirmPublicUnpublish, setConfirmPublicUnpublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [renamingTitle, setRenamingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);
  const savingTitleRef = useRef(false);
  const cancelTitleBlurRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const markdownRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // 从 RAG 搜索结果进入时，Markdown 页面滚动到命中的章节标题
  useEffect(() => {
    if (!focusAnchor || !page || page.format !== "markdown") return;
    const target = focusAnchor.split(" / ").pop()?.trim().toLowerCase();
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      const root = markdownRef.current;
      if (!root) return;
      const headings = Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6"));
      const match = headings.find((el) => (el.textContent || "").trim().toLowerCase().includes(target));
      match?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusAnchor, page]);

  // HTML 页面通过 postMessage 让预览 iframe 滚动到命中章节
  useEffect(() => {
    if (!focusAnchor || !page || page.format !== "html") return;
    const timer = window.setTimeout(() => {
      iframeRef.current?.contentWindow?.postMessage({ type: "knowledge-scroll", anchor: focusAnchor }, "*");
    }, 300);
    return () => window.clearTimeout(timer);
  }, [focusAnchor, page]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await panelRef.current?.requestFullscreen();
    } catch {
      toast.push("error", "当前浏览器无法进入全屏");
    }
  };

  const load = useCallback(async () => {
    try {
      setError(null);
      setPage(await fetchKnowledgePage(pageId, scope));
    } catch (exc) {
      setError((exc as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pageId, scope]);

  const pendingIndex = page?.index_status === "pending";

  useEffect(() => {
    if (!pendingIndex) return;
    const timer = window.setInterval(() => {
      void load();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [pendingIndex, load]);

  useEffect(() => {
    setLoading(true);
    setPage(null);
    setRenamingTitle(false);
    setTitleDraft("");
    setMetaOpen(false);
    setVersionsOpen(false);
    setEditOpen(false);
    setConfirmArchive(false);
    setConfirmDelete(false);
    setConfirmPublicPublish(false);
    setConfirmPublicUnpublish(false);
    void load();
  }, [load]);

  // 详情骨架至少保持 2s，避免接口很快时一闪而过
  const showSkeleton = useMinimumLoading(loading && !page);
  if (showSkeleton) {
    return <KnowledgeDetailSkeleton />;
  }

  if (error || !page) {
    return (
      <div className="flex h-full flex-col items-start gap-gutter-sm p-gutter-md">
        <EmptyText>{error ?? "知识页不存在"}</EmptyText>
        <div className="flex gap-2">
          <Button size="xs" variant="secondary" onClick={() => void load()}>重试</Button>
          {onClose && <Button size="xs" variant="ghost" onClick={onClose}>关闭</Button>}
        </div>
      </div>
    );
  }

  const version: KnowledgeVersion | undefined = page.content ?? page.pending;
  const pending = page.pending;
  const isArchived = page.status === "archived";
  const readOnly = scope === "public" || page.readonly;

  const canShare = page.status === "published" && Boolean(page.content);
  const copyShareLink = async () => {
    if (!canShare) {
      toast.push("error", "仅正式发布后的内容可以分享");
      return;
    }
    try {
      const result = await createKnowledgeShare(page.id, scope);
      await copyText(`${window.location.origin}${result.share_path}`);
      toast.push("success", "分享链接已复制");
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    }
  };

  const downloadDocument = () => {
    const anchor = document.createElement("a");
    anchor.href = knowledgeDownloadUrl(page.id, scope);
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const startRename = () => {
    if (readOnly || savingTitleRef.current) return;
    cancelTitleBlurRef.current = false;
    setTitleDraft(page.title);
    setRenamingTitle(true);
  };

  const cancelRename = () => {
    cancelTitleBlurRef.current = true;
    setRenamingTitle(false);
    setTitleDraft("");
  };

  const saveRename = async () => {
    if (savingTitleRef.current) return;
    const next = titleDraft.trim();
    if (!next) {
      toast.push("error", "知识页标题不能为空");
      return;
    }
    if (next === page.title) {
      setRenamingTitle(false);
      return;
    }
    savingTitleRef.current = true;
    setSavingTitle(true);
    try {
      await updateKnowledgePage(page.id, { title: next });
      setPage((prev) => (prev ? { ...prev, title: next } : prev));
      toast.push("success", "已重命名");
      setRenamingTitle(false);
      onChanged?.();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      savingTitleRef.current = false;
      setSavingTitle(false);
    }
  };
  const publication = page.publication;

  const openEditMarkdown = () => {
    const source = page.content ?? pending;
    setEditContent(source?.markdown_content ?? "");
    setEditSummary("");
    setEditOpen(true);
  };

  const cancelEditMarkdown = () => {
    if (saving) return;
    setEditOpen(false);
    setEditSummary("");
  };

  const submitMarkdown = async () => {
    if (!editContent.trim()) {
      toast.push("error", "Markdown 正文不能为空");
      return;
    }
    setSaving(true);
    try {
      await createKnowledgeVersion(page.id, {
        content_type: "markdown",
        markdown_content: editContent,
        change_summary: editSummary.trim() || "手动编辑 Markdown",
        created_by_type: "user",
      });
      toast.push("success", "已保存为待确认版本，预览确认后生效");
      setEditOpen(false);
      await load();
      onChanged?.();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const askAgentToEdit = () => {
    navigate("/chat", {
      state: { knowledgeEditTarget: { pageId: page.id, title: page.title } },
    });
  };

  const doArchive = async () => {
    setConfirmArchive(false);
    setBusy(true);
    try {
      await archiveKnowledgePage(page.id);
      toast.push("success", "已归档，归档页面不再进入 RAG 检索");
      await load();
      onChanged?.();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doRestore = async () => {
    setBusy(true);
    try {
      await restoreKnowledgePage(page.id);
      toast.push("success", "已恢复知识页");
      await load();
      onChanged?.();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doPublishPublic = async () => {
    setConfirmPublicPublish(false);
    setBusy(true);
    try {
      const result = publication
        ? await syncPublicKnowledgePage(publication.page_id)
        : await publishPublicKnowledgePage(page.id);
      toast.push(
        "success",
        result.updated
          ? `已发布到公共知识库 v${result.version.version_no}`
          : "公共版本已是最新",
      );
      await load();
      onChanged?.();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doUnpublishPublic = async () => {
    setConfirmPublicUnpublish(false);
    if (!publication) return;
    setBusy(true);
    try {
      await unpublishPublicKnowledgePage(publication.page_id);
      toast.push("success", "已从公共知识库下架，个人页面不受影响");
      await load();
      onChanged?.();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    setConfirmDelete(false);
    setBusy(true);
    try {
      await deleteKnowledgePage(page.id);
      toast.push("success", `已删除《${page.title}》`);
      if (onDeleted) onDeleted(page.id);
      else {
        await load();
        onChanged?.();
      }
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (editOpen && page.format === "markdown" && !readOnly) {
    return (
      <div ref={panelRef} className="knowledge-preview-panel flex h-full min-h-0 flex-col bg-light-surface dark:bg-dark-surface">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-light-outline-variant px-3 py-2 dark:border-dark-outline-variant">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Icon name="edit_note" size={16} className="shrink-0 text-light-primary dark:text-dark-primary" />
            <span className="shrink-0 font-label text-label-md font-medium text-light-on-surface dark:text-dark-on-surface">编辑 Markdown</span>
            <span className="min-w-0 truncate font-label text-label-sm text-light-outline dark:text-dark-outline">{page.title}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button variant="ghost" size="sm" onClick={cancelEditMarkdown} disabled={saving}>取消</Button>
            <Button variant="primary" size="sm" onClick={() => void submitMarkdown()} disabled={saving}>
              {saving ? "保存中…" : "保存草稿"}
            </Button>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 border-b border-light-outline-variant bg-light-surface-container-low/60 px-3 py-1.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low/60">
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 font-label text-label-xs text-light-outline dark:text-dark-outline">变更说明</span>
            <TextInput
              value={editSummary}
              onChange={(event) => setEditSummary(event.target.value)}
              placeholder="选填，例如：修正公式说明，补充示例"
              maxLength={200}
              aria-label="变更说明"
              className="!h-8 min-w-0 flex-1 !rounded-sm !px-2.5 !text-label-sm"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden">
          <MarkdownEditor value={editContent} onChange={setEditContent} ariaLabel="Markdown 正文" placeholder="开始编写 Markdown…" />
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-light-outline-variant px-3 py-1.5 font-label text-label-xs text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
          <span>保存后生成待确认草稿；预览确认后生效。</span>
          <span className="shrink-0 tabular-nums">{editContent.length} 字符</span>
        </div>
      </div>
    );
  }

  return (
    <div ref={panelRef} className="knowledge-preview-panel relative flex h-full min-h-0 flex-col bg-light-surface dark:bg-dark-surface">
      {isFullscreen && (
        <div className="absolute right-3 top-3 z-30">
          <Button
            variant="secondary"
            size="icon"
            onClick={() => void toggleFullscreen()}
            aria-label="退出全屏"
            title="退出全屏（Esc）"
            className="!h-8 !w-8 rounded-full border bg-light-surface/85 shadow-sm backdrop-blur dark:bg-dark-surface/85"
          >
            <Icon name="fullscreen_exit" size={16} />
          </Button>
        </div>
      )}
      {!isFullscreen && (
        <div className="flex shrink-0 items-center gap-2 border-b border-light-outline-variant px-3 py-1.5 dark:border-dark-outline-variant">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {renamingTitle ? (
              <TextInput
                autoFocus
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                maxLength={255}
                aria-label="知识页标题"
                disabled={savingTitle}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void saveRename();
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    cancelRename();
                  }
                }}
                onBlur={() => {
                  if (cancelTitleBlurRef.current) {
                    cancelTitleBlurRef.current = false;
                    return;
                  }
                  void saveRename();
                }}
                className="!h-7 max-w-[260px] min-w-[140px] flex-1 !rounded-sm !px-2 !py-0 !text-label-md"
              />
            ) : (
              <span className="flex min-w-0 items-center gap-1">
                <h2
                  className="min-w-0 truncate font-label text-label-md font-medium text-light-on-surface dark:text-dark-on-surface"
                  title={`${page.title}${page.summary ? `\n${page.summary}` : ""}`}
                  onDoubleClick={() => startRename()}
                >
                  {page.title}
                </h2>
                {!readOnly && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="重命名知识页"
                    title="重命名（或双击标题）"
                    disabled={savingTitle}
                    onClick={startRename}
                    className="!h-5 !w-5 shrink-0 text-light-outline hover:text-light-on-surface dark:text-dark-outline dark:hover:text-dark-on-surface"
                  >
                    <Icon name="edit" size={12} />
                  </Button>
                )}
                <IndexStatusBadge status={page.index_status} variant="layers" />
              </span>
            )}
            <FormatBadge format={page.format} />
            <StatusBadge status={page.status} />
            {readOnly && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-light-brand-purple/35 bg-light-brand-purple/10 px-1.5 py-0.5 font-label text-label-xs font-medium text-light-brand-purple dark:border-dark-context-1/45 dark:bg-dark-context-1/15 dark:text-dark-context-1">
                <Icon name="public" size={12} />
                公共知识库 · 只读
              </span>
            )}
            {!readOnly && publication && (
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 font-label text-label-xs font-medium ${
                publication.outdated
                  ? "bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container"
                  : "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
              }`}>
                <Icon name="public" size={12} />
                {publication.outdated ? "已公开 · 公共版本待更新" : "已公开"}
              </span>
            )}
            <span className="hidden min-w-0 truncate font-label text-label-sm text-light-outline sm:inline dark:text-dark-outline">
              {page.category_path || "未分类"} · v{version?.version_no ?? page.version_no}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {isAdmin && !readOnly && page.status === "published" && (
              <Button
                variant={publication?.outdated ? "primary" : "secondary"}
                size="xs"
                onClick={() => setConfirmPublicPublish(true)}
                disabled={busy}
                title={
                  publication
                    ? publication.outdated
                      ? "个人页已有更新版本，同步到公共知识库"
                      : "更新公共知识库中的公共版本"
                    : "把当前已发布版本发布到公共知识库"
                }
                className="!h-7 mr-1 shrink-0 !rounded-sm !px-2 !py-0 !text-label-sm"
              >
                <span className="flex items-center gap-1">
                  <Icon name="public" size={14} />
                  {publication ? "更新公共版本" : "发布到公共知识库"}
                </span>
              </Button>
            )}
            {page.format === "markdown" && !isArchived && !readOnly && (
              <Button variant="ghost" size="icon" onClick={openEditMarkdown} disabled={busy} title="编辑 Markdown" aria-label="编辑 Markdown" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name="edit" size={16} />
              </Button>
            )}
            {!isArchived && !readOnly && (
              <Button variant="ghost" size="icon" onClick={askAgentToEdit} disabled={busy} title="让 Agent 修改" aria-label="让 Agent 修改" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name="auto_fix_high" size={16} />
              </Button>
            )}
            {!readOnly && (
              <Button variant="ghost" size="icon" onClick={() => setMetaOpen(true)} disabled={isArchived || busy} title="编辑信息" aria-label="编辑信息" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name="tune" size={16} />
              </Button>
            )}
            {!readOnly && (
              <Button variant="ghost" size="icon" onClick={() => setVersionsOpen(true)} disabled={busy} title="版本历史" aria-label="版本历史" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name="history" size={16} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              disabled={!canShare}
              onClick={() => void copyShareLink()}
              title={canShare ? "复制分享链接" : "仅正式发布后的内容可以分享"}
              aria-label="复制分享链接"
              className="text-light-on-surface-variant dark:text-dark-on-surface-variant"
            >
              <Icon name="share" size={16} />
            </Button>
            <Button variant="ghost" size="icon" onClick={downloadDocument} title="下载文档" aria-label="下载文档" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Icon name="download" size={16} />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => void toggleFullscreen()} title="全屏预览" aria-label="全屏预览" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Icon name="fullscreen" size={16} />
            </Button>
            {!readOnly && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button variant="ghost" size="icon" title="更多操作" aria-label="更多操作" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <Icon name="more_horiz" size={17} />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={4}
                  className="z-50 min-w-[140px] rounded-md border border-light-outline-variant bg-light-surface p-1 shadow-lg data-[state=open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container"
                >
                  <DropdownMenu.Item asChild>
                    <Link
                      to={`/knowledge/pages/${page.id}`}
                      className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-on-surface outline-none hover:bg-light-surface-container-high data-[highlighted]:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high"
                    >
                      <Icon name="open_in_new" size={14} />
                      在新页面打开
                    </Link>
                  </DropdownMenu.Item>
                  {isAdmin && !publication && page.status === "published" && (
                    <DropdownMenu.Item
                      onSelect={() => setConfirmPublicPublish(true)}
                      className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-on-surface outline-none hover:bg-light-surface-container-high data-[highlighted]:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high"
                    >
                      <Icon name="public" size={14} />
                      发布到公共知识库
                    </DropdownMenu.Item>
                  )}
                  {isAdmin && publication && (
                    <>
                      <DropdownMenu.Item asChild>
                        <Link
                          to={`/knowledge?scope=public&page=${publication.page_id}`}
                          className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-on-surface outline-none hover:bg-light-surface-container-high data-[highlighted]:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high"
                        >
                          <Icon name="visibility" size={14} />
                          查看公共页面
                        </Link>
                      </DropdownMenu.Item>
                      {page.status === "published" && (
                        <DropdownMenu.Item
                          onSelect={() => setConfirmPublicPublish(true)}
                          className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-on-surface outline-none hover:bg-light-surface-container-high data-[highlighted]:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high"
                        >
                          <Icon name="sync" size={14} />
                          {publication.outdated ? "更新公共版本（有新版本）" : "更新公共版本"}
                        </DropdownMenu.Item>
                      )}
                      <DropdownMenu.Item
                        onSelect={() => setConfirmPublicUnpublish(true)}
                        className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-error-strong outline-none hover:bg-light-error/10 data-[highlighted]:bg-light-error/10 dark:text-dark-error dark:hover:bg-dark-error/10 dark:data-[highlighted]:bg-dark-error/10"
                      >
                        <Icon name="public_off" size={14} />
                        从公共知识库下架
                      </DropdownMenu.Item>
                    </>
                  )}
                  {!isArchived ? (
                    <>
                      <DropdownMenu.Item
                        onSelect={() => setConfirmArchive(true)}
                        className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-on-surface outline-none hover:bg-light-surface-container-high data-[highlighted]:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high"
                      >
                        <Icon name="archive" size={14} />
                        归档
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        onSelect={() => setConfirmDelete(true)}
                        className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-error-strong outline-none hover:bg-light-error/10 data-[highlighted]:bg-light-error/10 dark:text-dark-error dark:hover:bg-dark-error/10 dark:data-[highlighted]:bg-dark-error/10"
                      >
                        <Icon name="delete" size={14} />
                        删除
                      </DropdownMenu.Item>
                    </>
                  ) : (
                    <DropdownMenu.Item
                      onSelect={() => void doRestore()}
                      className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-on-surface outline-none hover:bg-light-surface-container-high data-[highlighted]:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high"
                    >
                      <Icon name="restore" size={14} />
                      恢复
                    </DropdownMenu.Item>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            )}
            {onClose && (
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="关闭预览" title="关闭预览" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name="close" size={16} />
              </Button>
            )}
          </div>
        </div>
      )}

      <div className={`flex min-h-0 flex-1 flex-col ${isFullscreen ? "" : "gap-gutter-xs p-gutter-xs"}`}>
        {!isFullscreen && isArchived && (
          <Card className="mx-1 shrink-0 border-light-warning/40 bg-light-warning-container/40 px-2 py-1.5 dark:border-dark-warning/40 dark:bg-dark-warning-container/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">已归档，不参与 RAG 检索。</p>
              <Button variant="secondary" size="xs" onClick={() => void doRestore()} disabled={busy}>恢复</Button>
            </div>
          </Card>
        )}

        {!isFullscreen && pending && (
          <Card className="mx-1 flex shrink-0 flex-wrap items-center justify-between gap-2 border-light-warning/40 bg-light-warning-container/40 px-2 py-1.5 dark:border-dark-warning/40 dark:bg-dark-warning-container/40">
            <div className="min-w-0">
              <p className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                {page.content ? "有待确认修改草稿" : "当前页面尚未发布"}（v{pending.version_no}）
                <span className="ml-2 font-body text-light-on-surface-variant dark:text-dark-on-surface-variant">{pending.change_summary || "确认前线上内容与 RAG 索引不会改变。"}</span>
              </p>
            </div>
            <Link to={`/knowledge/preview/${pending.id}`} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-sm bg-light-primary px-3 font-label text-label-md font-medium text-light-on-primary hover:opacity-90 dark:bg-dark-primary dark:text-dark-on-primary">
              <Icon name="visibility" size={14} />
              预览并确认
            </Link>
          </Card>
        )}

        <div className="flex min-h-0 flex-1 flex-col">
          {page.format === "html" ? (
            version?.html_entry_path ? (
              <iframe
                ref={iframeRef}
                key={`${version.id}-${theme}`}
                title={page.title}
                src={`${pageAssetUrl(page.id, version.html_entry_path, scope)}?v=${version.id}&theme=${theme}`}
                sandbox="allow-scripts allow-forms allow-modals allow-downloads"
                onLoad={() => {
                  if (focusAnchor) {
                    iframeRef.current?.contentWindow?.postMessage({ type: "knowledge-scroll", anchor: focusAnchor }, "*");
                  }
                }}
                className={`min-h-0 w-full flex-1 bg-light-surface dark:bg-dark-surface ${isFullscreen ? "rounded-none border-0" : "rounded-b-md"}`}
              />
            ) : (
              <div className="p-gutter-sm"><EmptyText>暂无可渲染的 HTML 内容。</EmptyText></div>
            )
          ) : version?.markdown_content ? (
            <div ref={markdownRef} className={`min-h-0 flex-1 overflow-y-auto ${isFullscreen ? "" : "px-gutter-md py-gutter-sm"}`}>
              <div className={`chat-report font-body text-body-md text-light-on-surface dark:text-dark-on-surface ${isFullscreen ? "mx-auto max-w-[1040px] px-gutter-lg py-gutter-md" : ""}`}>
                <MarkdownContent content={version.markdown_content} />
              </div>
            </div>
          ) : (
            <div className="p-gutter-sm"><EmptyText>还没有正文内容。</EmptyText></div>
          )}
        </div>
      </div>

      <MetaEditDialog open={metaOpen} page={page} onOpenChange={setMetaOpen} onSaved={() => { void load(); onChanged?.(); }} />
      {!readOnly && (
        <VersionHistoryDialog
          open={versionsOpen}
          pageId={page.id}
          currentPublishedVersionId={page.current_published_version_id}
          pendingVersionId={page.pending_version_id}
          onOpenChange={setVersionsOpen}
          onChanged={() => { void load(); onChanged?.(); }}
        />
      )}
      <ConfirmDialog
        open={confirmArchive}
        title="归档知识页"
        desc="归档后知识页不再进入 RAG 检索，也不会出现在默认列表；可以随时恢复。"
        confirmText="归档"
        onCancel={() => setConfirmArchive(false)}
        onConfirm={() => void doArchive()}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="删除知识页"
        desc={`确定删除《${page.title}》吗？版本历史、资源包与 RAG 索引会一并删除，且无法恢复。`}
        confirmText="确认删除"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void doDelete()}
      />
      <ConfirmDialog
        open={confirmPublicPublish}
        title={publication ? "更新公共版本" : "发布到公共知识库"}
        desc={
          publication
            ? `将把《${page.title}》当前已发布版本同步为新的公共知识页版本，普通用户只读；个人页面保持不变。`
            : `将把《${page.title}》当前已发布版本复制为公共知识库只读快照，所有登录用户可检索阅读；个人页面保持不变。`
        }
        confirmText={publication ? "确认更新" : "确认发布"}
        danger={false}
        onCancel={() => setConfirmPublicPublish(false)}
        onConfirm={() => void doPublishPublic()}
      />
      <ConfirmDialog
        open={confirmPublicUnpublish}
        title="从公共知识库下架"
        desc={`下架后《${page.title}》的公共副本会立即退出公共列表与搜索，个人知识页不受影响，可再次发布。`}
        confirmText="确认下架"
        danger
        onCancel={() => setConfirmPublicUnpublish(false)}
        onConfirm={() => void doUnpublishPublic()}
      />
    </div>
  );
}
