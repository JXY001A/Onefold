import { useEffect, useState } from "react";
import type { ContextCategory, ContextItem, ContextItemDetail } from "../../../lib/context";
import { categoryColor, tokenLabel } from "../../../lib/contextInsight";
import Icon from "../../ui/Icon";
import { EmptyText } from "../../ui/kit";
import ContextEntry from "./ContextEntry";

type Props = {
  categories: ContextCategory[];
  resetKey: string;
  detailOf: (item: ContextItem) => ContextItemDetail | null;
  isLoading: (item: ContextItem) => boolean;
  errorOf: (item: ContextItem) => string | null;
  onLoad: (item: ContextItem) => void;
  onFullscreen: (item: ContextItem, categoryLabel: string) => void;
};

/** 上下文浏览器分类列表：分类可独立展开，展开后列出该分类全部条目。 */
export default function ContextCategoryList({
  categories,
  resetKey,
  detailOf,
  isLoading,
  errorOf,
  onLoad,
  onFullscreen,
}: Props) {
  const visible = categories.filter((category) => category.tokens > 0 || category.items.length > 0);
  const total = visible.reduce((sum, category) => sum + category.tokens, 0);
  const firstKey = visible[0]?.key ?? "";
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    setOpenKeys(new Set(firstKey ? [firstKey] : []));
  }, [resetKey, firstKey]);

  if (visible.length === 0) return <EmptyText>这一轮没有记录到上下文条目。</EmptyText>;

  const toggle = (key: string) => {
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="-mx-gutter-sm flex flex-col">
      {visible.map((category) => {
        const open = openKeys.has(category.key);
        const pct = total > 0 ? ((category.tokens / total) * 100).toFixed(1) : "0.0";
        return (
          <div key={category.key} className="border-t border-light-outline-variant first:border-t-0 dark:border-dark-outline-variant">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => toggle(category.key)}
              className="flex w-full items-center gap-gutter-sm rounded-sm px-gutter-sm py-2 text-left hover:bg-light-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-light-primary dark:hover:bg-dark-surface-container-high dark:focus-visible:outline-dark-primary"
            >
              <Icon
                name="chevron_right"
                size={15}
                className={`shrink-0 text-light-outline transition-transform duration-state-change dark:text-dark-outline ${open ? "rotate-90" : ""}`}
              />
              <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${categoryColor(category.key)}`} />
              <span className="min-w-0 flex-1 truncate font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {category.label}
                {category.items.length > 1 && (
                  <span className="ml-1 text-light-outline dark:text-dark-outline">{category.items.length} 项</span>
                )}
              </span>
              <span className="w-14 shrink-0 text-right font-mono text-mono-sm font-semibold tabular-nums text-light-on-surface dark:text-dark-on-surface">
                {tokenLabel(category.tokens)}
              </span>
              <span className="w-12 shrink-0 text-right font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
                {pct}%
              </span>
            </button>
            {open && category.items.length > 0 && (
              <div className="mb-gutter-sm ml-gutter-md border-l border-light-outline-variant pl-gutter-sm pr-gutter-xs dark:border-dark-outline-variant">
                {category.items.map((item) => (
                  <ContextEntry
                    key={`${category.key}-${item.id}`}
                    item={item}
                    detail={detailOf(item)}
                    loading={isLoading(item)}
                    error={errorOf(item)}
                    onLoad={onLoad}
                    onFullscreen={(entry) => onFullscreen(entry, category.label)}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
