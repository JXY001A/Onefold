import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import MarkdownContent from "../components/common/MarkdownContent";
import ConfirmDialog from "../components/knowledge/ConfirmDialog";
import KnowledgeDialog from "../components/knowledge/KnowledgeDialog";
import MetaEditDialog from "../components/knowledge/MetaEditDialog";
import VersionHistoryDialog from "../components/knowledge/VersionHistoryDialog";
import { FormatBadge, StatusBadge } from "../components/knowledge/KnowledgeBits";
import { KnowledgeDetailSkeleton } from "../components/knowledge/KnowledgeSkeleton";
import Button from "../components/ui/button";
import Icon from "../components/ui/Icon";
import { Card, EmptyText } from "../components/ui/kit";
import { Field, Textarea } from "../components/ui/form";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../context/ThemeContext";
import {
  archiveKnowledgePage,
  createKnowledgeVersion,
  fetchKnowledgePage,
  pageAssetUrl,
  restoreKnowledgePage,
  type KnowledgePageDetail,
  type KnowledgeVersion,
} from "../lib/knowledge";

export default function KnowledgeReader() {
  const { pageId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const fromChat = searchParams.get("from") === "chat";
  const navigate = useNavigate();
  const toast = useToast();
  const { theme } = useTheme();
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

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="px-gutter-xl py-gutter-lg">
        <div className="mx-auto max-w-[900px] rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
          <KnowledgeDetailSkeleton />
        </div>
      </div>
    );
  }

  if (error || !page) {
    return (
      <div className="px-gutter-xl py-gutter-lg">
        <div className="mx-auto flex max-w-[900px] flex-col items-start gap-gutter-sm">
          <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">无法打开知识页</p>
          <EmptyText>{error ?? "知识页不存在"}</EmptyText>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => void load()}>重试</Button>
            <Link to="/knowledge" className="inline-flex items-center rounded-sm px-3 py-1.5 font-label text-label-sm text-light-primary hover:underline dark:text-dark-primary">返回知识库</Link>
          </div>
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
      const result = await createKnowledgeVersion(page.id, {
        content_type: "markdown",
        markdown_content: editContent,
        change_summary: editSummary.trim() || "手动编辑 Markdown",
        created_by_type: "user",
      });
      toast.push("success", "已生成待确认版本，请预览后确认发布");
      setEditOpen(false);
      navigate(`/knowledge/preview/${result.version.id}${fromChat ? "?from=chat" : ""}`);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const doArchive = async () => {
    setConfirmArchive(false);
    try {
      await archiveKnowledgePage(page.id);
      toast.push("success", "已归档，归档页面不再进入 RAG 检索");
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    }
  };

  const doRestore = async () => {
    try {
      await restoreKnowledgePage(page.id);
      toast.push("success", "已恢复知识页");
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    }
  };

  return (
    <div className="flex min-w-0 flex-col lg:h-full lg:overflow-y-auto">
      <div className="px-gutter-xl py-gutter-lg">
        <div className="mx-auto flex w-full max-w-[920px] flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <Link to={fromChat ? "/chat" : "/knowledge"} className="inline-flex items-center gap-1 rounded-sm font-label text-label-sm text-light-on-surface-variant hover:text-light-primary dark:text-dark-on-surface-variant dark:hover:text-dark-primary">
              <Icon name="arrow_back" size={15} />
              {fromChat ? "返回会话" : "返回知识库"}
            </Link>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setVersionsOpen(true)}>版本历史</Button>
              <Button variant="secondary" size="sm" onClick={() => setMetaOpen(true)} disabled={isArchived}>编辑信息</Button>
              {page.format === "markdown" && !isArchived && (
                <Button variant="secondary" size="sm" onClick={openEditMarkdown}>编辑 Markdown</Button>
              )}
              {isArchived ? (
                <Button variant="secondary" size="sm" onClick={() => void doRestore()}>恢复</Button>
              ) : (
                <Button variant="ghost" size="sm" className="text-light-error dark:text-dark-error" onClick={() => setConfirmArchive(true)}>归档</Button>
              )}
            </div>
          </div>

          <header className="flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center gap-2">
              <FormatBadge format={page.format} />
              <StatusBadge status={page.status} />
              {page.has_pending && <span className="rounded-sm bg-light-warning-container px-1.5 py-0.5 font-label text-label-xs text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container">有待确认草稿</span>}
              {page.visibility === "public" && <span className="rounded-sm bg-light-primary-container px-1.5 py-0.5 font-label text-label-xs text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">公开</span>}
            </div>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">{page.title}</h1>
            {page.summary && <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">{page.summary}</p>}
            <div className="flex flex-wrap items-center gap-2 font-label text-label-sm text-light-outline dark:text-dark-outline">
              <span>{page.category_path || "未分类"}</span>
              <span>·</span>
              <span>v{version?.version_no ?? page.version_no}</span>
              {version && (
                <>
                  <span>·</span>
                  <span>更新于 {new Date(version.created_at).toLocaleString("zh-CN")}</span>
                </>
              )}
              {page.tags.map((tag) => (
                <span key={tag} className="rounded-sm bg-light-surface-container-high px-1.5 py-0.5 text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">#{tag}</span>
              ))}
            </div>
          </header>

          {isArchived && (
            <Card className="border-light-warning/40 bg-light-warning-container/40 p-gutter-sm dark:border-dark-warning/40 dark:bg-dark-warning-container/40">
              <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">该知识页已归档，不参与 RAG 检索；恢复后会重新索引当前线上版本。</p>
            </Card>
          )}

          {pending && (
            <Card className="flex flex-wrap items-center justify-between gap-gutter-sm border-light-warning/40 bg-light-warning-container/40 p-gutter-sm dark:border-dark-warning/40 dark:bg-dark-warning-container/40">
              <div className="min-w-0">
                <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  {page.content ? "有一个待确认修改草稿" : "当前页面尚未发布"}{pending.version_no ? `（v${pending.version_no}）` : ""}
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {pending.change_summary || "等待预览确认；确认前线上内容与 RAG 索引不会改变。"}
                </p>
              </div>
              <Link to={`/knowledge/preview/${pending.id}${fromChat ? "?from=chat" : ""}`} className="inline-flex items-center gap-1 rounded-sm bg-light-primary px-3 py-1.5 font-label text-label-sm text-light-on-primary hover:opacity-90 dark:bg-dark-primary dark:text-dark-on-primary">
                <Icon name="visibility" size={14} />
                预览并确认
              </Link>
            </Card>
          )}

          {page.format === "html" ? (
            <div className="flex flex-col gap-gutter-sm">
              <Card className="flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-sm">
                <p className="min-w-0 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  HTML 页面由 Agent 修改：在主会话 <span className="font-mono text-mono-sm">@</span> 这篇知识页提出修改，生成草稿后预览确认发布。
                </p>
                <Link to="/chat" className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-light-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high">
                  <Icon name="chat" size={14} />
                  去主会话修改
                </Link>
              </Card>
              {version && version.html_entry_path ? (
                <iframe
                  key={`${version.id}-${theme}`}
                  title={page.title}
                  src={`${pageAssetUrl(page.id, version.html_entry_path)}?v=${version.id}&theme=${theme}`}
                  sandbox="allow-scripts allow-forms allow-modals allow-downloads"
                  className="h-[70vh] min-h-[480px] w-full rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface"
                />
              ) : (
                <EmptyText>暂无可渲染的 HTML 内容。</EmptyText>
              )}
            </div>
          ) : version?.markdown_content ? (
            <Card className="px-gutter-lg py-gutter-md">
              <div className="chat-report font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                <MarkdownContent content={version.markdown_content} />
              </div>
            </Card>
          ) : (
            <Card className="p-gutter-lg">
              <EmptyText>还没有正文内容。</EmptyText>
            </Card>
          )}
        </div>
      </div>

      <MetaEditDialog open={metaOpen} page={page} onOpenChange={setMetaOpen} onSaved={() => void load()} />
      <VersionHistoryDialog
        open={versionsOpen}
        pageId={page.id}
        currentPublishedVersionId={page.current_published_version_id}
        pendingVersionId={page.pending_version_id}
        onOpenChange={setVersionsOpen}
        onChanged={() => void load()}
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
            <Button variant="primary" size="sm" onClick={() => void submitMarkdown()} disabled={saving}>{saving ? "保存中…" : "保存并预览"}</Button>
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
    </div>
  );
}
