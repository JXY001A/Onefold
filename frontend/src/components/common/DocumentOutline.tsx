import { useEffect, useMemo, useState, type RefObject } from "react";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Heading = { id: string; text: string; level: number };
type OutlineNode = Heading & { children: OutlineNode[] };

type Props = {
  /** Markdown 渲染容器的 ref，用来查询标题和滚动 */
  containerRef: RefObject<HTMLElement | null>;
  /** 内容变化标识；变化时重新收集标题 */
  contentKey?: string | number | null;
  /** 右侧栏高度/吸附布局由使用方决定 */
  className?: string;
};

function buildTree(headings: Heading[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const stack: OutlineNode[] = [];
  headings.forEach((heading) => {
    const node: OutlineNode = { ...heading, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].level >= heading.level) {
      stack.pop();
    }
    if (stack.length > 0) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    stack.push(node);
  });
  return roots;
}

/** 文档大纲：默认展开、可整体收起，支持层级折叠和点击标题滚动到对应位置。 */
export default function DocumentOutline({ containerRef, contentKey, className = "" }: Props) {
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [expanded, setExpanded] = useState(true);
  const [collapsedItems, setCollapsedItems] = useState<Set<string>>(new Set());

  useEffect(() => {
    const root = containerRef.current;
    if (!root) {
      setHeadings([]);
      return;
    }
    let frame = 0;
    const collect = () => {
      frame = 0;
      const elements = Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6"));
      const used = new Set<string>();
      const items: Heading[] = [];
      elements.forEach((element, index) => {
        let id = element.id;
        if (!id) {
          const base = `doc-heading-${index + 1}`;
          id = base;
          let suffix = 2;
          while (used.has(id)) id = `${base}-${suffix++}`;
          element.id = id;
        }
        used.add(id);
        const text = (element.textContent || "").trim();
        if (text) items.push({ id, text, level: Number(element.tagName.slice(1)) });
      });
      setHeadings(items);
      setCollapsedItems(new Set());
    };
    // Markdown 可能在异步子组件挂载后才出现标题，用 MutationObserver 兜底
    const observer = new MutationObserver(() => {
      if (!frame) frame = window.requestAnimationFrame(collect);
    });
    observer.observe(root, { childList: true, subtree: true });
    collect();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [containerRef, contentKey]);

  const tree = useMemo(() => buildTree(headings), [headings]);
  const allIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (nodes: OutlineNode[]) => {
      nodes.forEach((node) => {
        if (node.children.length > 0) ids.push(node.id);
        walk(node.children);
      });
    };
    walk(tree);
    return ids;
  }, [tree]);
  const allCollapsed = allIds.length > 0 && allIds.every((id) => collapsedItems.has(id));

  if (headings.length === 0) return null;

  if (!expanded) {
    return (
      <aside
        aria-label="文档大纲"
        className={`flex w-9 shrink-0 flex-col items-center rounded-md border border-light-outline-variant bg-light-surface-container-low py-2 dark:border-dark-outline-variant dark:bg-dark-surface-container-low ${className}`}
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="展开大纲"
          title="展开大纲"
          onClick={() => setExpanded(true)}
          className="!h-7 !w-7 text-light-outline dark:text-dark-outline"
        >
          <Icon name="format_list_bulleted" size={16} />
        </Button>
      </aside>
    );
  }

  const jumpTo = (id: string) => {
    const target = document.getElementById(id);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const toggleItem = (id: string) => {
    setCollapsedItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNodes = (nodes: OutlineNode[], depth: number) =>
    nodes.map((node) => {
      const hasChildren = node.children.length > 0;
      const open = !collapsedItems.has(node.id);
      return (
        <div key={node.id}>
          <div className="flex items-center gap-0.5" style={{ paddingLeft: depth * 14 }}>
            {hasChildren ? (
              <button
                type="button"
                aria-label={open ? `收起 ${node.text}` : `展开 ${node.text}`}
                onClick={() => toggleItem(node.id)}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high dark:text-dark-outline dark:hover:bg-dark-surface-container-high"
              >
                <Icon name={open ? "expand_more" : "chevron_right"} size={14} />
              </button>
            ) : (
              <span className="h-5 w-5 shrink-0" />
            )}
            <button
              type="button"
              onClick={() => jumpTo(node.id)}
              title={node.text}
              className="min-w-0 flex-1 truncate rounded-sm px-1 py-1 text-left font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-high hover:text-light-primary dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high dark:hover:text-dark-primary"
            >
              {node.text}
            </button>
          </div>
          {hasChildren && open && <div>{renderNodes(node.children, depth + 1)}</div>}
        </div>
      );
    });

  return (
    <aside
      aria-label="文档大纲"
      className={`flex w-[190px] shrink-0 flex-col overflow-hidden rounded-md border border-light-outline-variant bg-light-surface-container-low dark:border-dark-outline-variant dark:bg-dark-surface-container-low xl:w-[220px] ${className}`}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-light-outline-variant px-3 py-2 dark:border-dark-outline-variant">
        <span className="font-label text-label-sm font-semibold text-light-on-surface dark:text-dark-on-surface">大纲</span>
        <div className="flex items-center gap-1">
          {allIds.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={allCollapsed ? "展开全部标题" : "收起全部标题"}
              title={allCollapsed ? "展开全部" : "收起全部"}
              onClick={() => setCollapsedItems(allCollapsed ? new Set() : new Set(allIds))}
              className="!h-6 !w-6 text-light-outline dark:text-dark-outline"
            >
              <Icon name={allCollapsed ? "unfold_more" : "unfold_less"} size={15} />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="收起大纲"
            title="收起大纲"
            onClick={() => setExpanded(false)}
            className="!h-6 !w-6 text-light-outline dark:text-dark-outline"
          >
            <Icon name="visibility_off" size={15} />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {renderNodes(tree, 0)}
      </div>
    </aside>
  );
}
