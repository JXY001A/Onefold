import { useCallback, useEffect, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Link, useNavigate } from "react-router-dom";
import { useToast } from "../../context/ToastContext";
import { useTheme } from "../../context/ThemeContext";
import {
  archiveKnowledgePage,
  createKnowledgeVersion,
  deleteKnowledgePage,
  fetchKnowledgePage,
  pageAssetUrl,
  restoreKnowledgePage,
  type KnowledgePageDetail,
  type KnowledgeVersion,
} from "../../lib/knowledge";
import MarkdownContent from "../common/MarkdownContent";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { Card, EmptyText } from "../ui/kit";
import { Field, Textarea } from "../ui/form";
import ConfirmDialog from "./ConfirmDialog";
import KnowledgeDialog from "./KnowledgeDialog";
import MetaEditDialog from "./MetaEditDialog";
import VersionHistoryDialog from "./VersionHistoryDialog";
import { FormatBadge, IndexStatusBadge, StatusBadge } from "./KnowledgeBits";

type Props = {
  pageId: string;
  focusAnchor?: string | null;
  onClose?: () => void;
  onChanged?: () => void;
  onDeleted?: (pageId: string) => void;
};

/** 知识库内嵌预览面板：阅读、元信息编辑、Markdown 编辑、Agent 修改入口、归档与删除。 */
export default function KnowledgeDetailPanel({ pageId, focusAnchor, onClose, onChanged, onDeleted }: Props) {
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
  const [busy, setBusy] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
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
      setPage(await fetchKnowledgePage(pageId));
    } catch (exc) {
      setError((exc as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pageId]);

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
    setMetaOpen(false);
    setVersionsOpen(false);
    setEditOpen(false);
    setConfirmArchive(false);
    setConfirmDelete(false);
    void load();
  }, [load]);

  if (loading && !page) {
    return <div className="p-gutter-md font-label text-label-sm text-light-outline dark:text-dark-outline">正在加载预览…</div>;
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

  const openEditMarkdown = () => {
    const source = page.content ?? pending;
    setEditContent(source?.markdown_content ?? "");
    setEditSummary("");
    setEditOpen(true);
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
            <h2
              className="min-w-0 truncate font-label text-label-md font-medium text-light-on-surface dark:text-dark-on-surface"
              title={`${page.title}${page.summary ? `\n${page.summary}` : ""}`}
            >
              {page.title}
            </h2>
            <FormatBadge format={page.format} />
            <StatusBadge status={page.status} />
            <IndexStatusBadge status={page.index_status} />
            <span className="hidden min-w-0 truncate font-label text-label-sm text-light-outline sm:inline dark:text-dark-outline">
              {page.category_path || "未分类"} · v{version?.version_no ?? page.version_no}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {page.format === "markdown" && !isArchived && (
              <Button variant="ghost" size="icon" onClick={openEditMarkdown} disabled={busy} title="编辑 Markdown" aria-label="编辑 Markdown" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name="edit" size={16} />
              </Button>
            )}
            {page.format === "html" && !isArchived && (
              <Button variant="ghost" size="icon" onClick={askAgentToEdit} disabled={busy} title="让 Agent 修改" aria-label="让 Agent 修改" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Icon name="auto_fix_high" size={16} />
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => setMetaOpen(true)} disabled={isArchived || busy} title="编辑信息" aria-label="编辑信息" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Icon name="tune" size={16} />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setVersionsOpen(true)} disabled={busy} title="版本历史" aria-label="版本历史" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Icon name="history" size={16} />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => void toggleFullscreen()} title="全屏预览" aria-label="全屏预览" className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Icon name="fullscreen" size={16} />
            </Button>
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
                        className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 font-label text-label-sm text-light-error outline-none hover:bg-light-error/10 data-[highlighted]:bg-light-error/10 dark:text-dark-error dark:hover:bg-dark-error/10 dark:data-[highlighted]:bg-dark-error/10"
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
            <Link to={`/knowledge/preview/${pending.id}`} className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-light-primary px-2 py-1 font-label text-label-sm text-light-on-primary hover:opacity-90 dark:bg-dark-primary dark:text-dark-on-primary">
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
                src={`${pageAssetUrl(page.id, version.html_entry_path)}?v=${version.id}&theme=${theme}`}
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
      <VersionHistoryDialog
        open={versionsOpen}
        pageId={page.id}
        currentPublishedVersionId={page.current_published_version_id}
        pendingVersionId={page.pending_version_id}
        onOpenChange={setVersionsOpen}
        onChanged={() => { void load(); onChanged?.(); }}
      />
      <KnowledgeDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        title="编辑 Markdown"
        desc="保存后生成待确认版本；预览确认前线上内容不变。"
        wide
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditOpen(false)} disabled={saving}>取消</Button>
            <Button variant="primary" size="sm" onClick={() => void submitMarkdown()} disabled={saving}>{saving ? "保存中…" : "保存"}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-gutter-md">
          <Field label="变更说明"><Textarea value={editSummary} onChange={(e) => setEditSummary(e.target.value)} rows={2} placeholder="例如：修正公式说明，补充示例" /></Field>
          <Field label="Markdown 正文"><Textarea value={editContent} onChange={(e) => setEditContent(e.target.value)} rows={16} className="font-mono text-mono-sm" /></Field>
        </div>
      </KnowledgeDialog>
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
    </div>
  );
}
