import { useMemo, useState } from "react";
import type { KnowledgeCategory, KnowledgePageSummary } from "../../lib/knowledge";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { IndexStatusBadge } from "./KnowledgeBits";

type Props = {
  categories: KnowledgeCategory[];
  pages: KnowledgePageSummary[];
  selectedPageId: string | null;
  selectMode?: boolean;
  checkedIds?: Set<string>;
  filtering?: boolean;
  onSelectPage: (page: KnowledgePageSummary) => void;
  onToggleCheck?: (pageId: string) => void;
  onCollapse?: () => void;
};

type PageRowProps = {
  page: KnowledgePageSummary;
  depth: number;
  active: boolean;
  selectMode: boolean;
  checked: boolean;
  onSelectPage: (page: KnowledgePageSummary) => void;
  onToggleCheck?: (pageId: string) => void;
};

function PageRow({ page, depth, active, selectMode, checked, onSelectPage, onToggleCheck }: PageRowProps) {
  return (
    <button
      type="button"
      onClick={() => (selectMode ? onToggleCheck?.(page.id) : onSelectPage(page))}
      aria-current={!selectMode && active ? "true" : undefined}
      aria-pressed={selectMode ? checked : undefined}
      style={{ paddingLeft: `${10 + depth * 16}px` }}
      className={`flex w-full items-center gap-1.5 rounded-sm py-1.5 pr-2 text-left font-label text-label-md transition-colors ${
        selectMode && checked
          ? "bg-light-primary-container/70 text-light-on-primary-container dark:bg-dark-primary-container/70 dark:text-dark-on-primary-container"
          : active
            ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
            : "text-light-on-surface-variant hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
      }`}
      title={page.title}
    >
      {selectMode && (
        <Icon
          name={checked ? "check_box" : "check_box_outline_blank"}
          size={16}
          filled={checked}
          className="shrink-0 opacity-80"
        />
      )}
      <Icon name={page.format === "html" ? "html" : "article"} size={15} className="shrink-0 opacity-70" />
      <span className="min-w-0 flex-1 truncate">{page.title}</span>
      <IndexStatusBadge status={page.index_status} compact />
      {page.has_pending && (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-light-warning dark:bg-dark-warning" aria-label="有待确认草稿" />
      )}
    </button>
  );
}

/** 知识库目录树：参考文件树的紧凑交互，叶子分类下直接挂知识页，点击文档即预览。 */
export default function KnowledgeNavTree({
  categories,
  pages,
  selectedPageId,
  selectMode = false,
  checkedIds,
  filtering = false,
  onSelectPage,
  onToggleCheck,
  onCollapse,
}: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const activeCategories = useMemo(() => categories.filter((c) => c.status === "active"), [categories]);
  // 后端 categories 是嵌套树，必须递归收集所有子分类 ID，否则子分类下的页面会被误判为未分类
  const categoryIds = useMemo(() => {
    const ids = new Set<string>();
    const walk = (nodes: KnowledgeCategory[]) => {
      nodes.forEach((node) => {
        if (node.status !== "active") return;
        ids.add(node.id);
        walk(node.children ?? []);
      });
    };
    walk(categories);
    return ids;
  }, [categories]);
  const uncategorizedPages = useMemo(
    () => pages.filter((page) => !page.category_id || !categoryIds.has(page.category_id)),
    [pages, categoryIds],
  );
  const pagesByCategory = useMemo(() => {
    const map = new Map<string, KnowledgePageSummary[]>();
    pages.forEach((page) => {
      if (!page.category_id || !categoryIds.has(page.category_id)) return;
      const list = map.get(page.category_id) ?? [];
      list.push(page);
      map.set(page.category_id, list);
    });
    map.forEach((list) => list.sort((a, b) => a.title.localeCompare(b.title, "zh-CN")));
    return map;
  }, [pages, categoryIds]);

  const allIds = useMemo(() => {
    const ids = ["__uncategorized__"];
    const walk = (nodes: KnowledgeCategory[]) => {
      nodes.forEach((node) => {
        ids.push(node.id);
        walk((node.children ?? []).filter((c) => c.status === "active"));
      });
    };
    walk(activeCategories.filter((c) => !c.parent_id));
    return ids;
  }, [activeCategories]);
  const allCollapsed = !filtering && allIds.length > 0 && allIds.every((id) => collapsed.has(id));

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (allCollapsed) setCollapsed(new Set());
    else setCollapsed(new Set(allIds));
  };

  const subtreeCount = (cat: KnowledgeCategory): number => {
    const direct = pagesByCategory.get(cat.id)?.length ?? 0;
    return direct + (cat.children ?? []).filter((c) => c.status === "active").reduce((sum, child) => sum + subtreeCount(child), 0);
  };

  const isExpanded = (id: string) => filtering || !collapsed.has(id);

  const renderCategory = (cat: KnowledgeCategory, depth: number) => {
    const children = (cat.children ?? []).filter((c) => c.status === "active");
    const ownPages = pagesByCategory.get(cat.id) ?? [];
    const hasItems = children.length > 0 || ownPages.length > 0;
    const expanded = isExpanded(cat.id);
    return (
      <div key={cat.id}>
        <button
          type="button"
          onClick={() => hasItems && toggleCollapse(cat.id)}
          aria-expanded={hasItems ? expanded : undefined}
          style={{ paddingLeft: `${8 + depth * 16}px` }}
          className={`flex w-full items-center gap-1 rounded-sm py-1.5 pr-2 text-left font-label text-label-md transition-colors ${
            hasItems ? "hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high" : ""
          } text-light-on-surface dark:text-dark-on-surface`}
        >
          <span className={`flex h-4 w-4 shrink-0 items-center justify-center transition-transform duration-state-change ${hasItems ? "opacity-70" : "opacity-0"} ${expanded ? "" : "-rotate-90"}`}>
            <Icon name="expand_more" size={15} />
          </span>
          <Icon name={expanded && hasItems ? "folder_open" : "folder"} size={16} className="shrink-0 text-light-primary/80 dark:text-dark-primary/80" />
          <span className="min-w-0 flex-1 truncate">{cat.name}</span>
          <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
            {subtreeCount(cat)}
          </span>
        </button>
        {hasItems && expanded && (
          <div className="flex flex-col gap-0.5">
            {children.map((child) => renderCategory(child, depth + 1))}
            {ownPages.map((page) => (
              <PageRow
                key={page.id}
                page={page}
                depth={depth + 1}
                active={selectedPageId === page.id}
                selectMode={selectMode}
                checked={Boolean(checkedIds?.has(page.id))}
                onSelectPage={onSelectPage}
                onToggleCheck={onToggleCheck}
              />
            ))}
          </div>
        )}
      </div>
    );
  };

  const roots = activeCategories.filter((c) => !c.parent_id);
  const uncategorizedExpanded = isExpanded("__uncategorized__");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 px-1 pb-1.5">
        <div className="flex min-w-0 items-center gap-0.5">
          {onCollapse && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="收起分类目录"
              title="收起分类目录"
              onClick={onCollapse}
              className="shrink-0 text-light-outline dark:text-dark-outline"
            >
              <Icon name="chevron_left" size={17} />
            </Button>
          )}
          <span className="truncate font-headline text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">分类目录</span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <span className="mr-1 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">{pages.length} 篇</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={allCollapsed ? "展开全部" : "收起全部"}
            title={allCollapsed ? "展开全部" : "收起全部"}
            onClick={toggleAll}
            disabled={allIds.length === 0}
            className="text-light-outline dark:text-dark-outline"
          >
            <Icon name={allCollapsed ? "unfold_more" : "unfold_less"} size={16} />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        <div className="flex flex-col gap-0.5">
          {roots.map((cat) => renderCategory(cat, 0))}

          {uncategorizedPages.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => toggleCollapse("__uncategorized__")}
                aria-expanded={uncategorizedExpanded}
                style={{ paddingLeft: "8px" }}
                className="flex w-full items-center gap-1 rounded-sm py-1.5 pr-2 text-left font-label text-label-md text-light-on-surface transition-colors hover:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
              >
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center opacity-70 transition-transform duration-state-change ${uncategorizedExpanded ? "" : "-rotate-90"}`}>
                  <Icon name="expand_more" size={15} />
                </span>
                <Icon name={uncategorizedExpanded ? "folder_open" : "folder"} size={16} className="shrink-0 text-light-outline dark:text-dark-outline" />
                <span className="min-w-0 flex-1 truncate">未分类</span>
                <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">{uncategorizedPages.length}</span>
              </button>
              {uncategorizedExpanded && (
                <div className="flex flex-col gap-0.5">
                  {uncategorizedPages.map((page) => (
                    <PageRow
                      key={page.id}
                      page={page}
                      depth={1}
                      active={selectedPageId === page.id}
                      selectMode={selectMode}
                      checked={Boolean(checkedIds?.has(page.id))}
                      onSelectPage={onSelectPage}
                      onToggleCheck={onToggleCheck}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {roots.length === 0 && uncategorizedPages.length === 0 && (
            <p className="px-2 py-4 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {filtering ? "没有匹配的知识页。" : "还没有知识页或分类。"}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
