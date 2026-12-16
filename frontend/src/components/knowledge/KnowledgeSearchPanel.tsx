import { useState } from "react";
import type { KnowledgeSearchHit, KnowledgeSearchResponse } from "../../lib/knowledge";
import { Badge } from "../ui/kit";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  query: string;
  loading: boolean;
  error: string | null;
  data: KnowledgeSearchResponse | null;
  clientMs?: number | null;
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

const RETRIEVAL_META: Record<
  KnowledgeSearchHit["retrieval"],
  { label: string; icon: string; className: string }
> = {
  keyword: {
    label: "关键词检索",
    icon: "manage_search",
    className:
      "border border-light-context-3/35 bg-light-context-3/10 text-light-brand-blue dark:border-dark-context-3/40 dark:bg-dark-context-3/15 dark:text-dark-context-3",
  },
  vector: {
    label: "稠密向量检索",
    icon: "scatter_plot",
    className:
      "border border-light-context-1/35 bg-light-context-1/10 text-light-brand-purple dark:border-dark-context-1/40 dark:bg-dark-context-1/15 dark:text-dark-context-1",
  },
  hybrid: {
    label: "关键词 + 稠密向量",
    icon: "auto_awesome",
    className:
      "border border-light-brand-purple/30 bg-gradient-to-r from-light-context-3/10 to-light-context-1/15 text-light-brand-purple dark:border-dark-context-1/40 dark:from-dark-context-3/15 dark:to-dark-context-1/20 dark:text-dark-context-1",
  },
  metadata: {
    label: "标题/摘要匹配",
    icon: "description",
    className:
      "border border-light-outline-variant bg-light-surface-container-high text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant",
  },
};

function formatScore(score: number): string {
  return Number.isInteger(score) ? score.toFixed(0) : score.toFixed(1);
}

function formatMs(ms: number): string {
  if (ms >= 100) return `${Math.round(ms)} ms`;
  if (ms >= 10) return `${ms.toFixed(1)} ms`;
  return `${ms.toFixed(2)} ms`;
}

const PATH_META: Record<string, { label: string; icon: string; className: string }> = {
  keyword: {
    label: "关键词路径",
    icon: "manage_search",
    className:
      "border border-light-brand-blue/35 bg-light-brand-blue/10 text-light-brand-blue dark:border-dark-context-3/40 dark:bg-dark-context-3/15 dark:text-dark-context-3",
  },
  semantic: {
    label: "语义兜底路径",
    icon: "auto_awesome",
    className:
      "border border-light-brand-purple/35 bg-light-brand-purple/10 text-light-brand-purple dark:border-dark-context-1/45 dark:bg-dark-context-1/15 dark:text-dark-context-1",
  },
  metadata: {
    label: "元数据兜底路径",
    icon: "description",
    className:
      "border border-light-outline-variant bg-light-surface-container-high text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant",
  },
  empty: {
    label: "无结果",
    icon: "search_off",
    className:
      "border border-light-outline-variant bg-light-surface-container-high text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant",
  },
};

function StatItem({
  icon,
  label,
  value,
  muted = false,
}: {
  icon: string;
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className={`flex min-w-0 items-center justify-between gap-2 ${muted ? "opacity-45" : ""}`}>
      <span className="flex min-w-0 items-center gap-1 font-label text-label-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <Icon name={icon} size={13} className="shrink-0" />
        <span className="truncate">{label}</span>
      </span>
      <span className="shrink-0 font-mono text-mono-sm font-semibold text-light-on-surface dark:text-dark-on-surface">{value}</span>
    </div>
  );
}

function formatDate(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getMonth() + 1}-${date.getDate()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** 知识库搜索结果面板：展示高相关 chunk / 未发布元数据兜底结果。 */
export default function KnowledgeSearchPanel({ query, loading, error, data, clientMs, onSelect, onClear, onRetry }: Props) {
  const items = data?.items ?? [];
  const trace = data?.trace;
  const pathMeta = trace ? PATH_META[trace.path] ?? PATH_META.empty : null;
  const [metricsExpanded, setMetricsExpanded] = useState(false);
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

      {trace && trace.steps.length > 0 && (() => {
        const stepByKey = Object.fromEntries(trace.steps.map((step) => [step.key, step]));
        const stats = trace.stats;
        const totalMs = clientMs ?? trace.total_ms;
        const lexicalSkipped = Boolean(stepByKey.lexical?.skipped);
        const vectorSkipped = Boolean(stepByKey.vector?.skipped);
        return (
          <div className="flex shrink-0 flex-col border-b border-light-outline-variant bg-light-surface-container-low dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-r from-light-brand-blue/[0.06] via-transparent to-light-brand-purple/[0.08] px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-light-brand-blue/15 text-light-brand-blue dark:bg-dark-context-3/15 dark:text-dark-context-3">
                    <Icon name="timer" size={14} filled />
                  </span>
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">总耗时</span>
                  <span className="font-mono text-title-md font-bold text-light-on-surface dark:text-dark-on-surface">
                    {formatMs(totalMs)}
                  </span>
                </span>
                <span className="h-4 w-px bg-light-outline-variant dark:bg-dark-outline-variant" />
                <span className="inline-flex items-center gap-1 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                  <Icon name="memory" size={13} />
                  后端 {formatMs(trace.total_ms)}
                </span>
                <span className="h-4 w-px bg-light-outline-variant dark:bg-dark-outline-variant" />
                <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <Icon name="format_list_bulleted" size={13} className="text-light-brand-blue dark:text-dark-context-3" />
                  结果 <span className="font-mono font-semibold text-light-on-surface dark:text-dark-on-surface">{data?.total ?? items.length}</span> 条
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {pathMeta && (
                  <span className={`inline-flex h-5 items-center gap-1 rounded px-2 font-label text-label-xs font-medium leading-none ${pathMeta.className}`}>
                    <Icon name={pathMeta.icon} size={12} />
                    {pathMeta.label}
                  </span>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setMetricsExpanded((value) => !value)}
                  aria-expanded={metricsExpanded}
                  aria-controls="knowledge-search-metrics-detail"
                  className="!h-6 !rounded !px-2 !py-0 !text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  <span className="flex items-center gap-0.5">
                    {metricsExpanded ? "收起" : "更多"}
                    <Icon
                      name="expand_more"
                      size={15}
                      className={`transition-transform duration-300 ease-out ${metricsExpanded ? "rotate-180" : ""}`}
                    />
                  </span>
                </Button>
              </div>
            </div>

            <div
              id="knowledge-search-metrics-detail"
              className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
                metricsExpanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
              }`}
            >
              <div className="min-h-0 overflow-hidden">
                <div className="flex flex-col gap-2.5 px-4 pb-3 pt-2.5">
                  <div className="flex flex-col gap-1">
                    <span className="font-label text-label-xs font-semibold text-light-outline dark:text-dark-outline">耗时分布</span>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {trace.steps.map((step) => (
                        <div
                          key={step.key}
                          className={`flex min-w-0 items-center justify-between gap-2 rounded-sm border border-light-outline-variant bg-light-surface/70 px-2 py-1.5 dark:border-dark-outline-variant dark:bg-dark-surface/60 ${
                            step.skipped ? "opacity-45" : ""
                          }`}
                        >
                          <span className="truncate font-label text-label-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {step.label}
                          </span>
                          <span className="shrink-0 font-mono text-mono-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                            {step.skipped ? "跳过" : formatMs(step.ms)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {stats && (
                    <div className="flex flex-col gap-1">
                      <span className="font-label text-label-xs font-semibold text-light-outline dark:text-dark-outline">召回统计</span>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-sm border border-light-outline-variant bg-light-surface/70 px-2.5 py-2 sm:grid-cols-4 dark:border-dark-outline-variant dark:bg-dark-surface/60">
                        <StatItem icon="tag" label="查询词项" value={`${stats.query_terms} 个`} />
                        <StatItem
                          icon="manage_search"
                          label="关键词候选"
                          value={lexicalSkipped ? "跳过" : `${stats.lexical_candidates}`}
                          muted={lexicalSkipped}
                        />
                        <StatItem
                          icon="scatter_plot"
                          label="向量候选"
                          value={vectorSkipped ? "跳过" : `${stats.vector_candidates}`}
                          muted={vectorSkipped}
                        />
                        <StatItem icon="call_merge" label="融合候选" value={`${stats.fused_candidates}`} />
                        <StatItem icon="article" label="内容命中" value={`${stats.chunk_hits}`} />
                        <StatItem icon="description" label="元数据" value={`${stats.metadata_hits}`} />
                        <StatItem icon="folder" label="命中文档" value={`${stats.matched_documents}`} />
                        <StatItem icon="subject" label="文本字数" value={stats.text_chars.toLocaleString("zh-CN")} />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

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
          <div className="flex flex-col gap-2 p-3">
            {items.map((hit, index) => (
              <button
                key={`${hit.kind}-${hit.chunk_id || hit.page_id}-${index}`}
                type="button"
                onClick={() => onSelect(hit)}
                className="flex w-full flex-col gap-1.5 rounded border border-light-outline-variant bg-light-surface/60 px-3 py-2.5 text-left transition-colors hover:border-light-primary/30 hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:bg-dark-surface/50 dark:hover:border-dark-primary/35 dark:hover:bg-dark-surface-container-high"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {(() => {
                    const meta = RETRIEVAL_META[hit.retrieval] ?? RETRIEVAL_META.metadata;
                    return (
                      <span
                        className={`inline-flex h-5 items-center gap-1 rounded px-2 font-label text-label-xs font-medium leading-none ${meta.className}`}
                      >
                        <Icon name={meta.icon} size={11} />
                        {meta.label}
                      </span>
                    );
                  })()}
                  {hit.kind === "chunk" && hit.score !== null && (
                    <span className="inline-flex h-5 items-center gap-1 rounded border border-light-context-5/35 bg-light-context-5/10 px-2 font-mono text-label-xs font-semibold leading-none text-light-success dark:border-dark-context-5/40 dark:bg-dark-context-5/15 dark:text-dark-context-5">
                      <Icon name="bolt" size={11} filled />
                      相关度 {formatScore(hit.score)} 分
                    </span>
                  )}
                  {hit.unpublished && <Badge tone="warning">未发布</Badge>}
                  <span className="ml-auto shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
                    {formatDate(hit.updated_at)}
                  </span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <Icon name={hit.format === "html" ? "html" : "article"} size={15} className="shrink-0 text-light-primary/80 dark:text-dark-primary/80" />
                  <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    {hit.title}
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
