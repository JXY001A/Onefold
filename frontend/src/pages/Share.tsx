import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import MarkdownContent from "../components/common/MarkdownContent";
import BrandMark from "../components/layout/BrandMark";
import Button from "../components/ui/button";
import Icon from "../components/ui/Icon";
import { useTheme } from "../context/ThemeContext";
import { fetchSharedKnowledge, type SharedKnowledge } from "../lib/knowledge";

function formatDate(iso: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 独立分享预览页：无应用外壳、免登录只读，只展示这一篇正式发布文档。 */
export default function Share() {
  const { token = "" } = useParams();
  const { theme } = useTheme();
  const [data, setData] = useState<SharedKnowledge | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSharedKnowledge(token)
      .then((payload) => {
        if (!cancelled) setData(payload);
      })
      .catch((exc) => {
        if (!cancelled) setError((exc as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const download = () => {
    if (!data) return;
    const anchor = document.createElement("a");
    anchor.href = data.download_url;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <div className="min-h-screen bg-light-background text-light-on-background antialiased dark:bg-dark-background dark:text-dark-on-background">
      <header className="sticky top-0 z-20 border-b border-light-outline-variant bg-light-surface/90 backdrop-blur dark:border-dark-outline-variant dark:bg-dark-surface/90">
        <div className="mx-auto flex w-full max-w-[1040px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark className="h-7 w-7" />
            <div className="min-w-0">
              <p className="wordmark-onefold text-title-md leading-5 text-light-on-surface dark:text-dark-on-surface">Onefold</p>
              <p className="font-label text-label-xs text-light-outline dark:text-dark-outline">文档分享</p>
            </div>
          </div>
          {data && (
            <Button
              variant="primary"
              size="sm"
              onClick={download}
              className="!h-8 shrink-0 !rounded-sm !px-3 !font-label !text-label-sm !font-medium"
            >
              <Icon name="download" size={15} />
              下载文档
            </Button>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1040px] flex-col gap-4 px-4 py-5 sm:gap-5 sm:px-6 sm:py-7 lg:px-8 lg:py-9">
        {loading && (
          <div className="flex flex-col gap-4" role="status" aria-label="正在加载分享文档">
            <div className="rounded-md border border-light-outline-variant bg-light-surface p-5 dark:border-dark-outline-variant dark:bg-dark-surface">
              <div className="of-skeleton h-4 w-24 rounded-sm" />
              <div className="of-skeleton mt-4 h-8 w-2/3 rounded-sm" />
              <div className="of-skeleton mt-3 h-4 w-full rounded-sm" />
              <div className="of-skeleton mt-2 h-4 w-4/5 rounded-sm" />
            </div>
            <div className="rounded-md border border-light-outline-variant bg-light-surface p-5 dark:border-dark-outline-variant dark:bg-dark-surface">
              <div className="of-skeleton h-4 w-full rounded-sm" />
              <div className="of-skeleton mt-3 h-4 w-11/12 rounded-sm" />
              <div className="of-skeleton mt-3 h-40 w-full rounded-sm" />
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="mx-auto flex max-w-md flex-col items-center gap-2 py-20 text-center">
            <Icon name="link_off" size={32} className="text-light-outline dark:text-dark-outline" />
            <p className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">无法打开分享内容</p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {error || "分享链接无效或内容已下架。"}
            </p>
          </div>
        )}

        {!loading && data && (
          <>
            <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
              <div className="h-1 bg-gradient-to-r from-light-brand-purple via-light-primary to-light-context-8 dark:from-dark-secondary dark:via-dark-primary dark:to-dark-context-8" />
              <div className="flex flex-col gap-3 p-4 sm:p-5 lg:p-6">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-sm bg-light-primary-container px-2 py-0.5 font-label text-label-xs text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">
                    {data.content_type === "html" ? "HTML" : "Markdown"}
                  </span>
                  <span className="rounded-sm bg-light-surface-container-high px-2 py-0.5 font-label text-label-xs text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
                    v{data.version_no}
                  </span>
                  {data.category_path && (
                    <span className="truncate font-label text-label-xs text-light-outline dark:text-dark-outline">
                      {data.category_path}
                    </span>
                  )}
                </div>
                <h1 className="break-words font-headline text-headline-md text-light-on-surface sm:text-headline-lg dark:text-dark-on-surface">
                  {data.title}
                </h1>
                {data.summary && (
                  <p className="font-body text-body-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant sm:text-body-md">
                    {data.summary}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-light-outline-variant pt-3 font-label text-label-xs text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
                  <span className="inline-flex items-center gap-1">
                    <Icon name="calendar_today" size={13} />
                    发布于 {formatDate(data.published_at)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Icon name="update" size={13} />
                    更新于 {formatDate(data.updated_at)}
                  </span>
                  {data.tags.length > 0 && (
                    <span className="flex flex-wrap items-center gap-1">
                      {data.tags.slice(0, 8).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-sm bg-light-surface-container-low px-1.5 py-0.5 text-light-on-surface-variant dark:bg-dark-surface-container-low dark:text-dark-on-surface-variant"
                        >
                          #{tag}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              </div>
            </section>

            {data.content_type === "html" && data.html_url ? (
              <section className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
                <iframe
                  title={data.title}
                  src={`${data.html_url}?theme=${theme}&v=${encodeURIComponent(`${data.version_no}-${data.updated_at || ""}`)}`}
                  sandbox="allow-scripts allow-forms allow-modals allow-downloads"
                  className="block h-[74vh] min-h-[460px] w-full border-0 bg-light-surface dark:bg-dark-surface sm:min-h-[620px]"
                />
              </section>
            ) : data.markdown_content ? (
              <article className="rounded-md border border-light-outline-variant bg-light-surface p-4 dark:border-dark-outline-variant dark:bg-dark-surface sm:p-6 lg:p-8">
                <div className="chat-report font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                  <MarkdownContent content={data.markdown_content} />
                </div>
              </article>
            ) : (
              <div className="rounded-md border border-light-outline-variant bg-light-surface p-6 text-center font-body text-body-sm text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface-variant">
                这篇文档暂无可预览内容。
              </div>
            )}
          </>
        )}
      </main>

      <footer className="border-t border-light-outline-variant py-5 text-center font-label text-label-xs text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
        由 Onefold 提供分享预览
      </footer>
    </div>
  );
}
