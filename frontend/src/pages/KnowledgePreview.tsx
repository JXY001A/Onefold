import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import MarkdownContent from "../components/common/MarkdownContent";
import ConfirmDialog from "../components/knowledge/ConfirmDialog";
import { FormatBadge, StatusBadge } from "../components/knowledge/KnowledgeBits";
import { KnowledgeDetailSkeleton } from "../components/knowledge/KnowledgeSkeleton";
import Button from "../components/ui/button";
import Icon from "../components/ui/Icon";
import { Card, EmptyText } from "../components/ui/kit";
import { useToast } from "../context/ToastContext";
import { useTheme } from "../context/ThemeContext";
import {
  discardKnowledgeVersion,
  fetchKnowledgePreview,
  previewAssetUrl,
  publishKnowledgeVersion,
  rollbackKnowledgeVersion,
  type KnowledgePreviewPayload,
} from "../lib/knowledge";

type Viewport = "desktop" | "tablet" | "mobile";

export default function KnowledgePreview() {
  const { versionId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const fromChat = searchParams.get("from") === "chat";
  const fromQuery = fromChat ? "?from=chat" : "";
  const navigate = useNavigate();
  const toast = useToast();
  const { theme } = useTheme();
  const [payload, setPayload] = useState<KnowledgePreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewport, setViewport] = useState<Viewport>("desktop");
  const [busy, setBusy] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);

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

  if (loading) {
    return (
      <div className="min-h-screen bg-light-background dark:bg-dark-background">
        <div className="mx-auto max-w-[900px] px-gutter-xl py-gutter-lg">
          <div className="rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
            <KnowledgeDetailSkeleton />
          </div>
        </div>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-gutter-sm bg-light-background px-gutter-lg text-center dark:bg-dark-background">
        <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">无法预览该版本</p>
        <EmptyText>{error ?? "版本不存在或无权访问"}</EmptyText>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={() => void load()}>重试</Button>
          <Link to="/knowledge" className="inline-flex items-center rounded-sm px-3 py-1.5 font-label text-label-sm text-light-primary hover:underline dark:text-dark-primary">返回知识库</Link>
        </div>
      </div>
    );
  }

  const { page, version, preflight, render } = payload;
  const isPending = version.status === "pending";
  const isCurrent = page.current_published_version_id === version.id;
  const canRollback = !isPending && !isCurrent && version.status !== "discarded";
  const widthClass = viewport === "mobile" ? "max-w-[390px]" : viewport === "tablet" ? "max-w-[768px]" : "max-w-none";
  const viewportOptions: { key: Viewport; label: string; icon: string }[] = [
    { key: "desktop", label: "桌面", icon: "desktop_windows" },
    { key: "tablet", label: "平板", icon: "tablet_mac" },
    { key: "mobile", label: "手机", icon: "smartphone" },
  ];

  const doPublish = async () => {
    setConfirmPublish(false);
    setBusy(true);
    try {
      const result = await publishKnowledgeVersion(page.id, version.id);
      const syncText = result.sync_status === "ready" ? "RAG 索引已同步" : result.sync_status === "failed" ? "RAG 索引同步失败，可稍后重试" : "未进入 RAG 索引";
      toast.push(result.sync_status === "failed" ? "error" : "success", `已发布 v${version.version_no}，${syncText}`);
      navigate(fromChat ? "/chat" : `/knowledge/pages/${page.id}`);
    } catch (exc) {
      const message = (exc as Error).message;
      if (message.includes("旧版本") || message.includes("已更新") || message.includes("冲突")) {
        setConflict(message);
      } else {
        toast.push("error", message);
      }
    } finally {
      setBusy(false);
    }
  };

  const doDiscard = async () => {
    setConfirmDiscard(false);
    setBusy(true);
    try {
      await discardKnowledgeVersion(page.id, version.id);
      toast.push("success", "已放弃待确认版本");
      if (fromChat) navigate("/chat");
      else if (page.current_published_version_id) navigate(`/knowledge/pages/${page.id}`);
      else navigate("/knowledge");
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const doRollback = async () => {
    setBusy(true);
    try {
      const result = await rollbackKnowledgeVersion(page.id, version.id);
      toast.push("success", `已基于 v${version.version_no} 生成待确认版本`);
      navigate(`/knowledge/preview/${result.version.id}${fromQuery}`);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-light-background font-body text-light-on-background dark:bg-dark-background dark:text-dark-on-background">
      <header className="sticky top-0 z-30 border-b border-light-outline-variant bg-light-surface/95 backdrop-blur dark:border-dark-outline-variant dark:bg-dark-surface/95">
        <div className="flex flex-wrap items-center gap-gutter-sm px-gutter-md py-gutter-sm">
          <button
            type="button"
            onClick={() => navigate(fromChat ? "/chat" : page.current_published_version_id ? `/knowledge/pages/${page.id}` : "/knowledge")}
            className="inline-flex items-center gap-1 rounded-sm px-2 py-1 font-label text-label-sm text-light-on-surface-variant hover:bg-light-surface-container-high dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high"
          >
            <Icon name="arrow_back" size={16} />
            {fromChat ? "返回会话" : "返回"}
          </button>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="min-w-0 max-w-[320px] truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">{page.title}</span>
            <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">v{version.version_no}</span>
            <StatusBadge status={version.status} />
            <FormatBadge format={version.content_type} />
          </div>
          <div className="flex items-center gap-1 rounded-sm border border-light-outline-variant p-0.5 dark:border-dark-outline-variant" aria-label="预览视口切换">
            {viewportOptions.map((item) => (
              <Button
                key={item.key}
                variant={viewport === item.key ? "primary" : "ghost"}
                size="xs"
                aria-pressed={viewport === item.key}
                onClick={() => setViewport(item.key)}
                className="gap-1"
              >
                <Icon name={item.icon} size={14} />
                <span className="hidden sm:inline">{item.label}</span>
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/knowledge/pages/${page.id}${fromQuery}`}
              className="inline-flex items-center gap-1 rounded-sm border border-light-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
            >
              {fromChat ? "打开阅读页" : "打开阅读页"}
            </Link>
            {canRollback && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void doRollback()}>回滚为此版本</Button>
            )}
            {isPending && (
              <>
                <Button variant="ghost" size="sm" className="text-light-error dark:text-dark-error" disabled={busy} onClick={() => setConfirmDiscard(true)}>放弃</Button>
                <Button variant="primary" size="sm" disabled={busy || !preflight.can_publish || Boolean(conflict)} onClick={() => setConfirmPublish(true)}>
                  <span className="flex items-center gap-1"><Icon name="check" size={15} />确认保存并发布</span>
                </Button>
              </>
            )}
          </div>
        </div>
        {conflict && (
          <div className="border-t border-light-error/30 bg-light-error/10 px-gutter-md py-gutter-xs font-body text-body-sm text-light-error dark:border-dark-error/30 dark:bg-dark-error/10 dark:text-dark-error">
            {conflict}
            <button type="button" onClick={() => void load()} className="ml-2 underline">重新加载预览</button>
          </div>
        )}
      </header>

      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-gutter-md p-gutter-md lg:flex-row">
        <main className={`mx-auto min-w-0 flex-1 transition-[max-width] duration-200 ${widthClass}`}>
          <div className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface shadow-sm dark:border-dark-outline-variant dark:bg-dark-surface">
            {render.content_type === "html" && render.html_url ? (
              <iframe
                key={`${version.id}-${theme}`}
                title={`${page.title} 预览`}
                src={`${previewAssetUrl(version.id, render.html_entry_path || "index.html")}?v=${version.id}&theme=${theme}`}
                sandbox="allow-scripts allow-forms allow-modals allow-downloads"
                className="h-[calc(100vh-150px)] min-h-[520px] w-full bg-light-surface dark:bg-dark-surface"
              />
            ) : render.markdown_content ? (
              <div className="chat-report px-gutter-lg py-gutter-lg font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                <MarkdownContent content={render.markdown_content} />
              </div>
            ) : (
              <div className="p-gutter-lg"><EmptyText>没有可预览的内容。</EmptyText></div>
            )}
          </div>
        </main>

        <aside className="w-full shrink-0 lg:w-[300px]">
          <div className="flex flex-col gap-gutter-md">
            <Card className="flex flex-col gap-gutter-sm p-gutter-md">
              <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">发布前检查</h2>
              {preflight.checks.length === 0 ? (
                <EmptyText>没有额外检查项。</EmptyText>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {preflight.checks.map((check, index) => (
                    <li key={`${check.text}-${index}`} className="flex items-start gap-1.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      <Icon
                        name={check.level === "ok" ? "check_circle" : check.level === "warn" ? "info" : "error"}
                        size={15}
                        className={check.level === "ok" ? "mt-0.5 shrink-0 text-light-success dark:text-dark-success" : check.level === "warn" ? "mt-0.5 shrink-0 text-light-warning dark:text-dark-warning" : "mt-0.5 shrink-0 text-light-error dark:text-dark-error"}
                      />
                      <span>{check.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="flex flex-col gap-gutter-sm p-gutter-md">
              <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">变更摘要</h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {version.change_summary || "（无变更摘要）"}
              </p>
              <dl className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-2 gap-y-1 font-label text-label-sm">
                <dt className="text-light-outline dark:text-dark-outline">分类</dt>
                <dd className="min-w-0 truncate text-light-on-surface dark:text-dark-on-surface">{page.category_path || "未分类"}</dd>
                <dt className="text-light-outline dark:text-dark-outline">摘要</dt>
                <dd className="text-light-on-surface dark:text-dark-on-surface">{page.summary || "未填写"}</dd>
                <dt className="text-light-outline dark:text-dark-outline">来源</dt>
                <dd className="text-light-on-surface dark:text-dark-on-surface">{version.created_by_type === "agent" ? "Agent 生成" : version.created_by_type === "import" ? "导入" : "用户"}</dd>
                {version.source_conversation_id && (
                  <>
                    <dt className="text-light-outline dark:text-dark-outline">来源会话</dt>
                    <dd className="min-w-0 truncate font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">{version.source_conversation_id}</dd>
                  </>
                )}
              </dl>
            </Card>

            <Card className="p-gutter-md">
              <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                只有确认发布后，该版本才会出现在线上阅读和 RAG 检索中；旧版本会保留，可随时回滚。
              </p>
            </Card>
          </div>
        </aside>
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
