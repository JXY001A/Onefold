import type { KnowledgeSearchHit, KnowledgeSearchResponse } from "../../lib/knowledge";
import { Badge } from "../ui/kit";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  query: string;
  loading: boolean;
  error: string | null;
  data: KnowledgeSearchResponse | null;
  onSelect: (hit: KnowledgeSearchHit) => void;
  onClear: () => void;
  onRetry: () => void;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  const usable = terms.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!usable.length || !text) return <>{text}</>;
  const pattern = new RegExp(`(${usable.map(escapeRegExp).join("|")})`, "gi");
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} className="rounded-sm bg-light-primary/20 px-0.5 text-light-on-surface dark:bg-dark-primary/35 dark:text-dark-on-surface">
            {part}
          </mark>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </>
  );
}

function formatDate(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}-${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** 知识库搜索结果面板：展示高相关 chunk / 未发布元数据兜底结果。 */
export default function KnowledgeSearchPanel({ query, loading, error, data, onSelect, onClear, onRetry }: Props) {
  const items = data?.items ?? [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-light-outline-variant px-4 py-2.5 dark:border-dark-outline-variant">
        <div className="min-w-0">
          <p className="truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            {loading && !data ? "正在检索…" : `在知识库中搜索“${query}”`}
          </p>
          <p className="mt-0.5 font-label text-label-sm text-light-outline dark:text-dark-outline">
            {loading
              ? "正在检索相关内容…"
              : data
                ? `${data.total} 条结果${data.mode === "hybrid" ? " · RAG 内容检索" : " · 标题/摘要匹配"}`
                : ""}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClear} className="!h-7 shrink-0 !rounded-sm !px-2 !py-0 !text-label-sm">
          <span className="flex items-center gap-1"><Icon name="close" size={14} />清除搜索</span>
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="font-body text-body-sm text-light-error dark:text-dark-error">搜索失败：{error}</p>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={onRetry}>重试</Button>
              <Button variant="ghost" size="sm" onClick={onClear}>清除搜索</Button>
            </div>
          </div>
        ) : loading && !items.length ? (
          <div className="flex h-full items-center justify-center p-6 font-label text-label-sm text-light-outline dark:text-dark-outline">
            正在检索知识库…
          </div>
        ) : !items.length ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">没有找到相关内容</p>
            <p className="max-w-md font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              可以换一个关键词；未发布的草稿只支持按标题、摘要和 Markdown 正文匹配，不会进入 RAG 内容检索。
            </p>
            <Button variant="secondary" size="sm" onClick={onClear}>清除搜索</Button>
          </div>
        ) : (
          <div className="flex flex-col divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            {items.map((hit, index) => (
              <button
                key={`${hit.kind}-${hit.chunk_id || hit.page_id}-${index}`}
                type="button"
                onClick={() => onSelect(hit)}
                className="flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Icon name={hit.format === "html" ? "html" : "article"} size={15} className="shrink-0 text-light-primary/80 dark:text-dark-primary/80" />
                  <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    {hit.title}
                  </span>
                  {hit.unpublished && <Badge tone="warning">未发布</Badge>}
                  {hit.kind === "metadata" && !hit.unpublished && <Badge>标题/摘要</Badge>}
                  <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
                    {formatDate(hit.updated_at)}
                  </span>
                </div>
                {(hit.category_path || hit.heading_path) && (
                  <div className="flex min-w-0 items-center gap-1.5 pl-6 font-label text-label-sm text-light-outline dark:text-dark-outline">
                    {hit.category_path && <span className="shrink-0">{hit.category_path}</span>}
                    {hit.category_path && hit.heading_path && <span>·</span>}
                    {hit.heading_path && <span className="min-w-0 truncate">{hit.heading_path}</span>}
                  </div>
                )}
                {hit.snippet && (
                  <p className="pl-6 font-body text-body-sm leading-6 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <span className="line-clamp-2">
                      <HighlightedText text={hit.snippet} terms={hit.terms} />
                    </span>
                  </p>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
