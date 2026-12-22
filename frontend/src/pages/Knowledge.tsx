import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useToast } from "../context/ToastContext";
import CategoryManageDialog from "../components/knowledge/CategoryManageDialog";
import ConfirmDialog from "../components/knowledge/ConfirmDialog";
import CreatePageDialog from "../components/knowledge/CreatePageDialog";
import KnowledgeDetailPanel from "../components/knowledge/KnowledgeDetailPanel";
import { KnowledgeDetailSkeleton, KnowledgeTreeSkeleton } from "../components/knowledge/KnowledgeSkeleton";
import KnowledgeNavTree from "../components/knowledge/KnowledgeNavTree";
import KnowledgeSearchPanel from "../components/knowledge/KnowledgeSearchPanel";
import TagFilter from "../components/knowledge/TagFilter";
import Button from "../components/ui/button";
import Icon from "../components/ui/Icon";
import SelectField from "../components/ui/select";
import { Card, EmptyText, PageHeader } from "../components/ui/kit";
import { TextInput } from "../components/ui/form";
import { useKnowledgeHome } from "../hooks/useKnowledge";
import { useMinimumLoading } from "../hooks/useMinimumLoading";
import { KNOWLEDGE_NAV_MAX_WIDTH, KNOWLEDGE_NAV_MIN_WIDTH, useKnowledgeNavWidth } from "../hooks/useKnowledgeNavWidth";
import { useKnowledgeSearch } from "../hooks/useKnowledgeSearch";
import {
  batchDeleteKnowledgePages,
  deleteKnowledgePage,
  updateKnowledgePage,
  type KnowledgePageSummary,
  type KnowledgeScope,
  type KnowledgeSearchHit,
  type KnowledgeStatus,
  type PageQuery,
} from "../lib/knowledge";

const STATUS_OPTIONS = [
  { value: "all", label: "全部状态" },
  { value: "published", label: "已发布" },
  { value: "inbox", label: "收件箱" },
  { value: "draft", label: "草稿" },
  { value: "archived", label: "已归档" },
];

export default function Knowledge() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedPageId = searchParams.get("page");
  const scope: KnowledgeScope = searchParams.get("scope") === "public" ? "public" : "personal";
  const isPublic = scope === "public";
  const previewRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<KnowledgeStatus | "">("");
  const [collectionId, setCollectionId] = useState("");
  const [tag, setTag] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [panelRefresh, setPanelRefresh] = useState(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // 进入页面或切换公共/个人知识库后，数据就绪时自动打开第一篇；手动关闭后不再自动弹
  const autoSelectRef = useRef(true);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<KnowledgePageSummary | null>(null);
  const [deletingOne, setDeletingOne] = useState(false);
  const {
    width: navWidth,
    dragging: navDragging,
    onPointerDown: onNavPointerDown,
    onPointerMove: onNavPointerMove,
    onPointerUp: onNavPointerUp,
    resizeBy: resizeNavBy,
    reset: resetNavWidth,
  } = useKnowledgeNavWidth();

  // 搜索放在最上方，输入防抖后查询后端（正文关键词也能命中）
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(searchInput.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setCheckedIds(new Set());
  }, [status, collectionId, tag, query]);

  useEffect(() => {
    setStatus("");
    setCollectionId("");
    setTag("");
    setSearchInput("");
    setQuery("");
    setSelectMode(false);
    setCheckedIds(new Set());
  }, [scope]);

  const queryParams = useMemo<PageQuery>(
    () => ({
      status: isPublic ? undefined : status,
      collection_id: collectionId || undefined,
      tag: tag || undefined,
      limit: 200,
    }),
    [status, collectionId, tag, isPublic],
  );
  const { items, allPages, categories, collections, tags, loading, error, dataScope, reload } =
    useKnowledgeHome(queryParams, scope);
  const activeCategories = categories.filter((c) => c.status === "active");
  const hasTreeFilter = Boolean(status || collectionId || tag);
  const hasFilter = Boolean(status || collectionId || tag || query);
  const visiblePages = hasTreeFilter ? items : allPages;
  const focusAnchor = searchParams.get("anchor");
  const searchText = query.trim();
  const search = useKnowledgeSearch(query, isPublic ? undefined : status || undefined, scope);
  const searchLoading = search.loading || (Boolean(searchInput.trim()) && searchInput.trim() !== query);

  const clearSearch = () => {
    setSearchInput("");
    setQuery("");
  };

  const changeScope = (next: KnowledgeScope) => {
    if (next === scope) return;
    autoSelectRef.current = true;
    const params = new URLSearchParams(searchParams);
    if (next === "public") params.set("scope", "public");
    else params.delete("scope");
    params.delete("page");
    params.delete("anchor");
    setSearchParams(params, { replace: true });
  };

  const selectPage = (pageId: string | null, anchor?: string) => {
    const next = new URLSearchParams(searchParams);
    if (pageId) next.set("page", pageId);
    else next.delete("page");
    if (pageId && anchor) next.set("anchor", anchor);
    else next.delete("anchor");
    setSearchParams(next, { replace: true });
    if (pageId && typeof window !== "undefined" && window.innerWidth < 1024) {
      window.setTimeout(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    }
  };

  useEffect(() => {
    if (loading || dataScope !== scope || !autoSelectRef.current) return;
    autoSelectRef.current = false;
    if (selectedPageId || searchText) return;
    const first = visiblePages[0];
    if (first) selectPage(first.id);
  }, [loading, dataScope, scope, selectedPageId, searchText, visiblePages, selectPage]);

  const clearFilters = () => {
    setStatus("");
    setCollectionId("");
    setTag("");
    setSearchInput("");
    setQuery("");
  };

  const openSearchHit = (hit: KnowledgeSearchHit) => {
    setSearchInput("");
    setQuery("");
    selectPage(hit.page_id, hit.heading_path || undefined);
  };

  const toggleSelectMode = () => {
    setSelectMode((prev) => !prev);
    setCheckedIds(new Set());
  };

  const toggleCheck = (pageId: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  };

  const allVisibleChecked = visiblePages.length > 0 && visiblePages.every((item) => checkedIds.has(item.id));
  const toggleCheckAll = () => {
    if (allVisibleChecked) {
      setCheckedIds((prev) => {
        const next = new Set(prev);
        visiblePages.forEach((item) => next.delete(item.id));
        return next;
      });
    } else {
      setCheckedIds((prev) => new Set([...prev, ...visiblePages.map((item) => item.id)]));
    }
  };

  const doBatchDelete = async () => {
    const ids = [...checkedIds];
    if (!ids.length) return;
    setBatchDeleteOpen(false);
    setDeleting(true);
    try {
      const result = await batchDeleteKnowledgePages(ids);
      toast.push("success", `已删除 ${result.count} 篇知识页`);
      setCheckedIds(new Set());
      if (selectedPageId && result.deleted.includes(selectedPageId)) selectPage(null);
      await reload();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  // dataScope 与当前 scope 不一致时（首帧/刚切换）就展示骨架，避免闪旧 scope 数据
  const skeletonActive = dataScope !== scope || (loading && !visiblePages.length);
  // 骨架至少保持 1s，避免接口很快时一闪而过
  const showTreeSkeleton = useMinimumLoading(skeletonActive);

  const renamePage = async (pageId: string, title: string): Promise<boolean> => {
    const next = title.trim();
    if (!next) {
      toast.push("error", "知识页标题不能为空");
      return false;
    }
    try {
      await updateKnowledgePage(pageId, { title: next });
      toast.push("success", "已重命名");
      await reload();
      return true;
    } catch (exc) {
      toast.push("error", (exc as Error).message);
      return false;
    }
  };

  const doDeletePage = async () => {
    if (!deleteTarget) return;
    const { id, title } = deleteTarget;
    setDeleteTarget(null);
    setDeletingOne(true);
    try {
      await deleteKnowledgePage(id);
      toast.push("success", `已删除《${title}》`);
      if (selectedPageId === id) selectPage(null);
      await reload();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setDeletingOne(false);
    }
  };

  const movePageToCategory = async (pageId: string, categoryId: string | null) => {
    try {
      await updateKnowledgePage(pageId, { category_id: categoryId });
      toast.push("success", categoryId ? "已移动到指定分类" : "已移到未分类");
      await reload();
      setPanelRefresh((value) => value + 1);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    }
  };

  const detailPanel = selectedPageId ? (
    <KnowledgeDetailPanel
      key={`${selectedPageId}-${panelRefresh}`}
      pageId={selectedPageId}
      scope={scope}
      focusAnchor={focusAnchor}
      onClose={() => selectPage(null)}
      onChanged={() => void reload()}
      onDeleted={(id) => {
        if (selectedPageId === id) selectPage(null);
        setCheckedIds((prev) => {
          if (!prev.has(id)) return prev;
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        void reload();
      }}
    />
  ) : null;

  const emptyPreview = hasFilter && visiblePages.length === 0 ? (
    <>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
        <Icon name="search_off" size={22} />
      </span>
      <p className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">没有匹配的知识页</p>
      <EmptyText>可以清除筛选条件或换一个关键词；也可以直接在主会话里让 Agent 整理知识库。</EmptyText>
      <Button variant="secondary" size="sm" onClick={clearFilters}>清除筛选</Button>
    </>
  ) : allPages.length === 0 ? (
    <>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
        <Icon name={isPublic ? "public" : "auto_stories"} size={22} />
      </span>
      <p className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
        {isPublic ? "公共知识库还没有内容" : "知识库还是空的"}
      </p>
      <EmptyText>
        {isPublic
          ? "管理员发布已发布知识页后会出现在这里，支持只读浏览、检索与引用。"
          : "新建一篇 Markdown 知识页，导入已有 Markdown / HTML，或在主会话中让 Agent 帮你沉淀知识。"}
      </EmptyText>
      {!isPublic && (
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="primary" size="md" onClick={() => setCreateOpen(true)}>新建页面</Button>
          <Link to="/knowledge/import" className="inline-flex items-center rounded-sm border border-light-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high">
            导入内容
          </Link>
        </div>
      )}
    </>
  ) : (
    <>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
        <Icon name={isPublic ? "public" : "auto_stories"} size={22} />
      </span>
      <p className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
        {isPublic ? "选择公共知识页开始阅读" : "选择知识页开始预览"}
      </p>
      <EmptyText>
        {isPublic
          ? "在左侧目录中点击公共知识页，直接在这里只读阅读；公共内容为管理员发布的版本快照。"
          : "在左侧分类目录中点击文档，直接在这里阅读、编辑 Markdown 或让 Agent 修改 HTML。"}
      </EmptyText>
    </>
  );

  return (
    <div className="flex min-w-0 flex-col px-gutter-md py-gutter-md lg:h-full lg:min-h-0 lg:overflow-hidden">
      <div className="mx-auto flex w-full min-w-0 max-w-none flex-1 flex-col gap-gutter-sm lg:min-h-0">
        <div className="flex shrink-0 flex-col gap-gutter-sm transition-opacity duration-200 ease-out motion-reduce:transition-none lg:opacity-60 lg:hover:opacity-100 lg:focus-within:opacity-100">
        <PageHeader
          title="知识库"
          desc={isPublic ? "管理员发布的公共知识页，所有人可只读检索与引用。" : undefined}
          actions={
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <div className="inline-flex h-8 items-center rounded-sm border border-light-outline-variant bg-light-surface-container-low p-0.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
                <Button
                  variant={scope === "personal" ? "primary" : "ghost"}
                  size="xs"
                  aria-pressed={scope === "personal"}
                  onClick={() => changeScope("personal")}
                  className="!h-6 !rounded-sm !px-2.5 !py-0 !text-label-md"
                >
                  我的知识库
                </Button>
                <Button
                  variant={scope === "public" ? "primary" : "ghost"}
                  size="xs"
                  aria-pressed={scope === "public"}
                  onClick={() => changeScope("public")}
                  className="!h-6 !rounded-sm !px-2.5 !py-0 !text-label-md"
                >
                  公共知识库
                </Button>
              </div>
              {!isPublic && (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setManageOpen(true)}>
                    <span className="flex items-center gap-1.5"><Icon name="account_tree" size={14} />管理分类</span>
                  </Button>
                  <Link to="/knowledge/import" className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-light-outline-variant bg-light-surface px-3 font-label text-label-md text-light-on-surface transition-colors hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high">
                    <Icon name="upload_file" size={14} />
                    导入
                  </Link>
                  <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                    <span className="flex items-center gap-1.5"><Icon name="add" size={15} />新建页面</span>
                  </Button>
                </>
              )}
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-1.5">
          {sidebarCollapsed && (
            <Button variant="secondary" size="sm" onClick={() => setSidebarCollapsed(false)} title="展开分类目录" aria-label="展开分类目录" className="shrink-0">
              <span className="flex items-center gap-1.5">
                <Icon name="chevron_right" size={14} />
                分类目录
              </span>
            </Button>
          )}
          <div className="relative min-w-[200px] flex-1">
            <Icon name="search" size={14} className="pointer-events-none absolute left-2 top-1/2 z-10 -translate-y-1/2 text-light-outline dark:text-dark-outline" />
            <TextInput
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="搜索知识页内容（RAG 检索）…"
              type="search"
              className="!h-8 !rounded-sm !pl-7 !pr-7 !text-label-sm"
              aria-label="搜索知识页"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="清空搜索"
                title="清空搜索"
                onClick={clearSearch}
                className="absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
              >
                <Icon name="close" size={13} />
              </button>
            )}
          </div>
          {!isPublic && (
            <SelectField
              label="状态筛选"
              icon="filter_list"
              value={status || "all"}
              options={STATUS_OPTIONS}
              onChange={(value) => setStatus(value === "all" ? "" : (value as KnowledgeStatus))}
              className="!h-8 min-w-[96px] shrink-0 justify-between !rounded-sm !py-0 !pl-2 !pr-1.5 !text-label-sm"
            />
          )}
          {collections.length > 0 && (
            <SelectField
              label="专题集筛选"
              icon="folder_special"
              value={collectionId || "all"}
              options={[{ value: "all", label: "全部专题集" }, ...collections.map((c) => ({ value: c.id, label: c.title }))]}
              onChange={(value) => setCollectionId(value === "all" ? "" : value)}
              className="!h-8 min-w-[96px] shrink-0 justify-between !rounded-sm !py-0 !pl-2 !pr-1.5 !text-label-sm"
            />
          )}
          {tags.length > 0 && <TagFilter tags={tags} value={tag} onChange={setTag} />}
          {hasFilter && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="shrink-0">
              清除筛选
            </Button>
          )}
          {!isPublic && (
            <Button variant={selectMode ? "primary" : "secondary"} size="sm" onClick={toggleSelectMode} aria-pressed={selectMode} className="shrink-0">
              <span className="flex items-center gap-1.5">
                <Icon name={selectMode ? "close" : "checklist"} size={13} />
                {selectMode ? "退出批量" : "批量删除"}
              </span>
            </Button>
          )}
        </div>
        </div>

        {!isPublic && selectMode && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-md border border-light-outline-variant bg-light-surface-container-low px-3 py-2 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
            <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
              已选 {checkedIds.size} 篇
            </span>
            <Button variant="ghost" size="sm" className="!h-7 !rounded-sm !px-2 !py-0 !text-label-sm" onClick={toggleCheckAll} disabled={visiblePages.length === 0}>
              {allVisibleChecked ? "取消全选" : `全选当前（${visiblePages.length}）`}
            </Button>
            <Button variant="danger" size="sm" disabled={!checkedIds.size || deleting} onClick={() => setBatchDeleteOpen(true)} className="!h-7 !rounded-sm !px-2 !py-0 !text-label-sm">
              <span className="flex items-center gap-1"><Icon name="delete" size={13} />删除所选</span>
            </Button>
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
              在左侧目录中点击文档即可勾选
            </span>
          </div>
        )}

        <div
          style={{ "--knowledge-nav-width": `${navWidth}px` } as CSSProperties}
          className={`relative grid min-h-0 flex-1 transition-[grid-template-columns,gap] duration-200 ease-out motion-reduce:transition-none ${
            navDragging ? "select-none" : ""
          } ${sidebarCollapsed ? "grid-cols-1 gap-0 lg:grid-cols-[0px_minmax(0,1fr)]" : "gap-gutter-sm lg:grid-cols-[var(--knowledge-nav-width)_minmax(0,1fr)]"}`}
        >
          <aside
            aria-label="知识库分类目录"
            aria-hidden={sidebarCollapsed}
            inert={sidebarCollapsed}
            className={`min-h-0 min-w-0 overflow-hidden transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none ${
              sidebarCollapsed
                ? "pointer-events-none max-lg:hidden lg:-translate-x-2 lg:opacity-0"
                : "translate-x-0 opacity-100 lg:opacity-60 lg:hover:opacity-100 lg:focus-within:opacity-100"
            }`}
          >
            <Card className="flex h-[46vh] min-h-[300px] flex-col overflow-hidden lg:h-full lg:min-h-0">
              {showTreeSkeleton ? (
                <KnowledgeTreeSkeleton />
              ) : (
                <KnowledgeNavTree
                  categories={activeCategories}
                  pages={visiblePages}
                  selectedPageId={selectedPageId}
                  selectMode={!isPublic && selectMode}
                  checkedIds={checkedIds}
                  filtering={hasTreeFilter}
                  onSelectPage={(page) => selectPage(page.id)}
                  onToggleCheck={isPublic ? undefined : toggleCheck}
                  onDeletePage={!isPublic ? setDeleteTarget : undefined}
                  onRenamePage={!isPublic ? renamePage : undefined}
                  onMovePage={!isPublic ? (pageId, categoryId) => void movePageToCategory(pageId, categoryId) : undefined}
                  onCollapse={() => setSidebarCollapsed(true)}
                />
              )}
            </Card>
          </aside>

          {!sidebarCollapsed && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整分类目录宽度"
              aria-valuemin={KNOWLEDGE_NAV_MIN_WIDTH}
              aria-valuemax={KNOWLEDGE_NAV_MAX_WIDTH}
              aria-valuenow={navWidth}
              tabIndex={0}
              title="拖拽调整宽度，双击恢复默认"
              onPointerDown={onNavPointerDown}
              onPointerMove={onNavPointerMove}
              onPointerUp={onNavPointerUp}
              onDoubleClick={resetNavWidth}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  resizeNavBy(-24);
                } else if (event.key === "ArrowRight") {
                  event.preventDefault();
                  resizeNavBy(24);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  resetNavWidth();
                }
              }}
              className="group absolute inset-y-0 z-30 hidden w-4 -translate-x-1/2 cursor-col-resize touch-none select-none items-center justify-center outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary lg:flex dark:focus-visible:outline-dark-primary"
              style={{ left: `calc(${navWidth}px - 0.5px)` }}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-y-3 left-1/2 w-px -translate-x-1/2 transition-colors duration-state-change ${
                  navDragging
                    ? "bg-light-primary dark:bg-dark-primary"
                    : "bg-light-primary/35 group-hover:bg-light-primary/70 group-focus-visible:bg-light-primary/70 dark:bg-dark-primary/35 dark:group-hover:bg-dark-primary/70 dark:group-focus-visible:bg-dark-primary/70"
                }`}
              />
              <span
                aria-hidden="true"
                className={`relative flex h-8 w-3.5 items-center justify-center rounded-full border bg-light-surface shadow-sm transition-colors duration-state-change dark:bg-dark-surface ${
                  navDragging
                    ? "border-light-primary text-light-primary dark:border-dark-primary dark:text-dark-primary"
                    : "border-light-outline-variant text-light-outline group-hover:border-light-primary group-hover:text-light-primary dark:border-dark-outline-variant dark:text-dark-outline dark:group-hover:border-dark-primary dark:group-hover:text-dark-primary"
                }`}
              >
                <Icon name="drag_indicator" size={12} />
              </span>
            </div>
          )}

          <section ref={previewRef} className="min-h-0 min-w-0">
            <Card className="flex h-[70vh] min-h-[420px] flex-col overflow-hidden lg:h-full lg:min-h-0">
              {searchText ? (
                <KnowledgeSearchPanel
                  query={query}
                  loading={searchLoading}
                  error={search.error}
                  data={search.data}
                  clientMs={search.clientMs}
                  onSelect={openSearchHit}
                  onClear={clearSearch}
                  onRetry={search.retry}
                />
              ) : showTreeSkeleton && !selectedPageId ? (
                <KnowledgeDetailSkeleton />
              ) : error && !visiblePages.length ? (
                <div className="flex h-full flex-col items-center justify-center gap-gutter-sm p-gutter-lg text-center">
                  <EmptyText>{error}</EmptyText>
                  <Button variant="secondary" size="sm" onClick={() => void reload()}>重试</Button>
                </div>
              ) : detailPanel ? (
                detailPanel
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-gutter-sm p-gutter-lg text-center">
                  {emptyPreview}
                </div>
              )}
            </Card>
          </section>
        </div>
      </div>

      <CreatePageDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => {
          void reload();
        }}
      />
      <CategoryManageDialog open={manageOpen} categories={categories} onOpenChange={setManageOpen} onChanged={() => void reload()} />
      <ConfirmDialog
        open={batchDeleteOpen}
        title={`删除所选 ${checkedIds.size} 篇知识页`}
        desc="删除后这些知识页的版本历史、资源包与 RAG 索引会一并删除，且无法恢复。"
        confirmText="确认删除"
        onCancel={() => setBatchDeleteOpen(false)}
        onConfirm={() => void doBatchDelete()}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `删除知识页《${deleteTarget.title}》` : "删除知识页"}
        desc="删除后这篇知识页的版本历史、资源包与 RAG 索引会一并删除，且无法恢复。"
        confirmText="确认删除"
        onCancel={() => {
          if (!deletingOne) setDeleteTarget(null);
        }}
        onConfirm={() => void doDeletePage()}
      />
    </div>
  );
}
