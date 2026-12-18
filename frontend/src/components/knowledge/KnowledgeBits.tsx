import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import type { KnowledgeCategory, KnowledgePageSummary } from "../../lib/knowledge";
import { STATUS_LABEL } from "../../lib/knowledge";
import Button from "../ui/button";
import { Badge, Card } from "../ui/kit";
import Icon from "../ui/Icon";
import Tooltip from "../ui/tooltip";

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "published" ? "primary" : status === "pending" ? "warning" : "neutral";
  return <Badge tone={tone}>{STATUS_LABEL[status] ?? status}</Badge>;
}

export function IndexStatusBadge({
  status,
  error = null,
  compact = false,
  variant = "icon",
}: {
  status?: string | null;
  error?: string | null;
  compact?: boolean;
  variant?: "icon" | "layers";
}) {
  if (status !== "ready" && status !== "pending" && status !== "failed") return null;
  const title =
    status === "ready" ? "已建立向量索引" : status === "pending" ? "索引正在构建" : "索引构建失败";
  const hint =
    status === "ready"
      ? "可用于语义检索"
      : status === "pending"
        ? "构建完成后自动生效"
        : error
          ? error
          : "当前无法用于语义检索";
  // 悬停提示统一说明状态；失败时透出后端返回的构建错误摘要
  const tooltip = (
    <span className="flex max-w-[280px] flex-col gap-0.5 whitespace-normal text-left">
      <span>{title}</span>
      <span className="opacity-80">{hint}</span>
    </span>
  );
  if (variant === "layers") {
    // 目录树与详情标题统一使用 layers 图标：绿=已建立，黄=构建中，红=构建失败
    const layerTone =
      status === "ready"
        ? "text-light-success"
        : status === "pending"
          ? "text-light-warning-strong dark:text-dark-warning"
          : "text-light-error-strong dark:text-dark-error";
    return (
      <Tooltip content={tooltip}>
        <span
          aria-label={title}
          role="img"
          className={`inline-flex shrink-0 items-center ${layerTone} ${
            status === "pending" ? "animate-pulse motion-reduce:animate-none" : ""
          }`}
        >
          <Icon name="layers" size={15} />
        </span>
      </Tooltip>
    );
  }
  const icon = status === "ready" ? "check_circle" : status === "pending" ? "sync" : "error";
  const tone =
    status === "ready"
      ? "text-light-primary dark:text-dark-primary"
      : status === "pending"
        ? "text-light-warning-strong dark:text-dark-warning"
        : "text-light-error-strong dark:text-dark-error";
  return (
    <Tooltip content={tooltip}>
      <span
        aria-label={title}
        role="img"
        className={`inline-flex shrink-0 items-center ${tone}`}
      >
        <Icon name={icon} size={compact ? 13 : 14} filled={status === "ready"} />
      </span>
    </Tooltip>
  );
}

export function FormatBadge({ format }: { format: string }) {
  return (
    <span className="rounded-sm border border-light-outline-variant px-1.5 py-0.5 font-mono text-mono-sm text-light-on-surface-variant dark:border-dark-outline-variant dark:text-dark-on-surface-variant">
      {format === "html" ? "HTML" : "MD"}
    </span>
  );
}

export function KnowledgeCard({
  page,
  selected = false,
  checked = false,
  onOpen,
  onToggleCheck,
}: {
  page: KnowledgePageSummary;
  selected?: boolean;
  checked?: boolean;
  onOpen?: (page: KnowledgePageSummary) => void;
  onToggleCheck?: (pageId: string) => void;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-gutter-sm">
        <h3 className="min-w-0 flex-1 font-headline text-title-md text-light-on-surface group-hover:text-light-primary dark:text-dark-on-surface dark:group-hover:text-dark-primary">
          {page.title}
        </h3>
        <div className="flex shrink-0 items-center gap-1">
          <FormatBadge format={page.format} />
          <StatusBadge status={page.status} />
        </div>
      </div>
      {page.summary && (
        <p className="line-clamp-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {page.summary}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-gutter-xs font-label text-label-sm text-light-outline dark:text-dark-outline">
        <span>{page.category_path || "未分类"}</span>
        <span>·</span>
        <span>v{page.version_no}</span>
        {page.has_pending && (
          <>
            <span>·</span>
            <span className="text-light-warning-strong dark:text-dark-warning">有待确认草稿</span>
          </>
        )}
      </div>
      {page.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {page.tags.slice(0, 4).map((tag) => (
            <span key={tag} className="rounded-sm bg-light-surface-container-high px-1.5 py-0.5 font-label text-label-xs text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
              #{tag}
            </span>
          ))}
        </div>
      )}
    </>
  );
  const main = onOpen ? (
    <button
      type="button"
      onClick={() => onOpen(page)}
      className="flex min-w-0 flex-1 flex-col gap-gutter-xs text-left outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
    >
      {body}
    </button>
  ) : (
    <Link to={`/knowledge?page=${page.id}`} className="flex min-w-0 flex-1 flex-col gap-gutter-xs outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary">
      {body}
    </Link>
  );
  return (
    <Card
      className={`group flex h-full min-w-0 gap-gutter-sm p-gutter-md transition-colors ${
        selected ? "border-light-primary dark:border-dark-primary" : "hover:border-light-primary dark:hover:border-dark-primary"
      }`}
    >
      {onToggleCheck && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={checked ? `取消选择 ${page.title}` : `选择 ${page.title}`}
          aria-pressed={checked}
          onClick={(event) => {
            event.stopPropagation();
            onToggleCheck(page.id);
          }}
          className="-ml-1 shrink-0 self-start text-light-outline dark:text-dark-outline"
        >
          <Icon name={checked ? "check_box" : "check_box_outline_blank"} size={18} filled={checked} />
        </Button>
      )}
      {main}
    </Card>
  );
}

export function KnowledgeEmpty({ title, desc, action }: { title: string; desc: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-gutter-sm rounded-md border border-dashed border-light-outline-variant px-gutter-lg py-12 text-center dark:border-dark-outline-variant">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
        <Icon name="auto_stories" size={20} />
      </span>
      <p className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">{title}</p>
      <p className="max-w-md font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{desc}</p>
      {action}
    </div>
  );
}

export function CategoryTree({
  categories,
  activeId,
  onSelect,
  includeUncategorized = true,
}: {
  categories: KnowledgeCategory[];
  activeId: string;
  onSelect: (id: string) => void;
  includeUncategorized?: boolean;
}) {
  const rowClass = (active: boolean, depth: number) =>
    clsx(
      "flex w-full items-center justify-between gap-2 rounded-sm py-1.5 pr-2 text-left font-label text-label-md transition-colors",
      depth > 0 ? "pl-5" : "pl-2",
      active
        ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
        : "text-light-on-surface-variant hover:bg-light-surface-container-high dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high",
    );
  const renderNodes = (nodes: KnowledgeCategory[], depth: number) =>
    nodes.map((node) => (
      <div key={node.id}>
        <button type="button" className={rowClass(activeId === node.id, depth)} onClick={() => onSelect(node.id)} aria-pressed={activeId === node.id}>
          <span className="min-w-0 truncate">{node.name}</span>
          <span className="shrink-0 font-mono text-mono-sm opacity-70">{node.page_count}</span>
        </button>
        {node.children?.length > 0 && <div className="mt-0.5 flex flex-col gap-0.5">{renderNodes(node.children, depth + 1)}</div>}
      </div>
    ));
  return (
    <div className="flex flex-col gap-0.5">
      {includeUncategorized && (
        <button type="button" className={rowClass(activeId === "", 0)} onClick={() => onSelect("")} aria-pressed={activeId === ""}>
          <span>全部知识页</span>
        </button>
      )}
      {renderNodes(categories, 0)}
    </div>
  );
}
