import { useMemo, useState, type DragEvent } from "react";
import type { KnowledgeCategory, KnowledgePageSummary } from "../../lib/knowledge";
import Button from "../ui/button";
import Collapse from "../ui/collapse";
import Icon from "../ui/Icon";
import KnowledgeNavPageRow from "./KnowledgeNavPageRow";

type Props = {
  categories: KnowledgeCategory[];
  pages: KnowledgePageSummary[];
  selectedPageId: string | null;
  selectMode?: boolean;
  checkedIds?: Set<string>;
  filtering?: boolean;
  onSelectPage: (page: KnowledgePageSummary) => void;
  onToggleCheck?: (pageId: string) => void;
  onDeletePage?: (page: KnowledgePageSummary) => void;
  onRenamePage?: (pageId: string, title: string) => Promise<boolean>;
  onMovePage?: (pageId: string, categoryId: string | null) => void;
  onCollapse?: () => void;
};

const GUIDE_CLASS =
  "ml-3 mt-1 flex flex-col gap-1 border-l border-light-outline-variant pl-2 dark:border-dark-outline-variant";

/** 分类/未分类文件夹行：左侧展开箭头与文件夹图标，右侧页面计数。 */
function FolderRow({
  label,
  count,
  expanded,
  hasItems,
  rootGroup = false,
  mutedFolder = false,
  dropActive = false,
  onToggle,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  label: string;
  count: number;
  expanded: boolean;
  hasItems: boolean;
  rootGroup?: boolean;
  mutedFolder?: boolean;
  dropActive?: boolean;
  onToggle: () => void;
  onDragOver?: (event: DragEvent<HTMLButtonElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (event: DragEvent<HTMLButtonElement>) => void;
}) {
  const iconSize = rootGroup ? 16 : 15;
  return (
    <button
      type="button"
      onClick={() => hasItems && onToggle()}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      aria-expanded={hasItems ? expanded : undefined}
      className={`flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1 text-left transition-colors duration-state-change ${
        dropActive
          ? "bg-light-primary-container/70 ring-1 ring-light-primary dark:bg-dark-primary-container/70 dark:ring-dark-primary"
          : hasItems
            ? "hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
            : ""
      } text-light-on-surface-variant hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:text-dark-on-surface`}
    >
      <span className="flex min-w-0 items-center gap-1">
        <span
          className={`flex h-4 w-4 shrink-0 items-center justify-center text-light-outline transition-transform duration-state-change dark:text-dark-outline ${
            hasItems ? "" : "opacity-0"
          } ${expanded ? "" : "-rotate-90"}`}
        >
          <Icon name="expand_more" size={iconSize} />
        </span>
        <Icon
          name={expanded && hasItems ? "folder_open" : "folder"}
          size={iconSize}
          className={`shrink-0 ${
            rootGroup && !mutedFolder
              ? "text-light-primary dark:text-dark-primary"
              : "text-light-outline dark:text-dark-outline"
          }`}
        />
        <span className="min-w-0 truncate font-label text-label-md font-normal">{label}</span>
      </span>
      <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
        {count}
      </span>
    </button>
  );
}

/** 知识库目录树：头部统计与全部折叠、带引导线的分类层级、悬停操作与底部索引汇总。 */
export default function KnowledgeNavTree({
  categories,
  pages,
  selectedPageId,
  selectMode = false,
  checkedIds,
  filtering = false,
  onSelectPage,
  onToggleCheck,
  onDeletePage,
  onRenamePage,
  onMovePage,
  onCollapse,
}: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [draggingPageId, setDraggingPageId] = useState<string | null>(null);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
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

  const isDraggingPage = (event: DragEvent<HTMLElement>) =>
    Boolean(draggingPageId) || event.dataTransfer.types.includes("application/x-onefold-page");

  const handleFolderDragOver = (event: DragEvent<HTMLButtonElement>, folderId: string) => {
    if (!onMovePage || !isDraggingPage(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragOverFolder(folderId);
  };

  const handleFolderDrop = (event: DragEvent<HTMLButtonElement>, categoryId: string | null) => {
    if (!onMovePage) return;
    event.preventDefault();
    const pageId = draggingPageId || event.dataTransfer.getData("application/x-onefold-page");
    setDraggingPageId(null);
    setDragOverFolder(null);
    if (pageId) onMovePage(pageId, categoryId);
  };

  const renderPage = (page: KnowledgePageSummary) => (
    <KnowledgeNavPageRow
      key={page.id}
      page={page}
      active={selectedPageId === page.id}
      selectMode={selectMode}
      checked={Boolean(checkedIds?.has(page.id))}
      onSelectPage={onSelectPage}
      onToggleCheck={onToggleCheck}
      onDeletePage={onDeletePage}
      onRenamePage={onRenamePage}
      draggable={!selectMode && Boolean(onMovePage) && !page.readonly}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-onefold-page", page.id);
        setDraggingPageId(page.id);
      }}
      onDragEnd={() => {
        setDraggingPageId(null);
        setDragOverFolder(null);
      }}
    />
  );

  const renderCategory = (cat: KnowledgeCategory, rootGroup: boolean) => {
    const children = (cat.children ?? []).filter((c) => c.status === "active");
    const ownPages = pagesByCategory.get(cat.id) ?? [];
    const hasItems = children.length > 0 || ownPages.length > 0;
    const expanded = isExpanded(cat.id);
    return (
      <div key={cat.id}>
        <FolderRow
          label={cat.name}
          count={subtreeCount(cat)}
          expanded={expanded}
          hasItems={hasItems}
          rootGroup={rootGroup}
          dropActive={dragOverFolder === cat.id}
          onToggle={() => toggleCollapse(cat.id)}
          onDragOver={(event) => handleFolderDragOver(event, cat.id)}
          onDragLeave={() => {
            if (dragOverFolder === cat.id) setDragOverFolder(null);
          }}
          onDrop={(event) => handleFolderDrop(event, cat.id)}
        />
        {hasItems && (
          <Collapse open={expanded}>
            <div className={GUIDE_CLASS}>
              {children.map((child) => renderCategory(child, false))}
              {ownPages.map(renderPage)}
            </div>
          </Collapse>
        )}
      </div>
    );
  };

  const roots = activeCategories.filter((c) => !c.parent_id);
  const uncategorizedExpanded = isExpanded("__uncategorized__");
  const indexedCount = pages.filter((page) => page.index_status === "ready").length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-light-outline-variant px-3 dark:border-dark-outline-variant">
        <div className="flex min-w-0 items-center gap-1">
          {onCollapse && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="收起分类目录"
              title="收起分类目录"
              onClick={onCollapse}
              className="shrink-0 text-light-outline dark:text-dark-outline"
            >
              <Icon name="chevron_left" size={18} />
            </Button>
          )}
          <h2 className="truncate font-headline text-label-lg text-light-on-surface dark:text-dark-on-surface">分类目录</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <span className="px-1 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
            {pages.length} 篇
          </span>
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
      </header>

      <nav aria-label="文档树" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
        {roots.map((cat) => renderCategory(cat, true))}

        {uncategorizedPages.length > 0 && (
          <div>
            <FolderRow
              label="未分类"
              count={uncategorizedPages.length}
              expanded={uncategorizedExpanded}
              hasItems
              rootGroup
              mutedFolder
              dropActive={dragOverFolder === "__uncategorized__"}
              onToggle={() => toggleCollapse("__uncategorized__")}
              onDragOver={(event) => handleFolderDragOver(event, "__uncategorized__")}
              onDragLeave={() => {
                if (dragOverFolder === "__uncategorized__") setDragOverFolder(null);
              }}
              onDrop={(event) => handleFolderDrop(event, null)}
            />
            <Collapse open={uncategorizedExpanded}>
              <div className={GUIDE_CLASS}>{uncategorizedPages.map(renderPage)}</div>
            </Collapse>
          </div>
        )}

        {roots.length === 0 && uncategorizedPages.length === 0 && (
          <p className="px-2 py-4 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {filtering ? "没有匹配的知识页。" : "还没有知识页或分类。"}
          </p>
        )}
      </nav>

      <footer className="flex shrink-0 items-center justify-between border-t border-light-outline-variant px-3 py-2 dark:border-dark-outline-variant">
        <span className="inline-flex items-center gap-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
          <span className="text-light-success">
            <Icon name="layers" size={15} />
          </span>
          已建立向量索引
        </span>
        <span className="font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
          {indexedCount}/{pages.length}
        </span>
      </footer>
    </div>
  );
}
