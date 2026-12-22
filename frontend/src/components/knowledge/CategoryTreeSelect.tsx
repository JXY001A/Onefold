import * as Popover from "@radix-ui/react-popover";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "../../context/ToastContext";
import {
  categoryLabelPath,
  fetchCategories,
  flattenCategories,
  type KnowledgeCategory,
} from "../../lib/knowledge";
import Icon from "../ui/Icon";
import CategoryCreateForm from "./CategoryCreateForm";
import CategoryTreeNodes from "./CategoryTreeNodes";

type Props = {
  /** 选中的分类 ID，null 表示未分类 */
  value: string | null;
  onChange: (value: string | null) => void;
};

/** 级联分类选择器：树形展开选择，并支持在任意一级分类下新建自定义分类。 */
export default function CategoryTreeSelect({ value, onChange }: Props) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [parentId, setParentId] = useState<string | null>(null);

  const flat = useMemo(() => flattenCategories(categories), [categories]);
  const selectedLabel = value ? categoryLabelPath(categories, value) || "分类已失效" : "未分类";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCategories(await fetchCategories());
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    setParentId(null);
    void load();
  }, [open, load]);

  // 打开时自动展开当前选中分类的祖先节点
  useEffect(() => {
    if (!open) return;
    const map = new Map(flat.map((item) => [item.id, item]));
    const next = new Set<string>();
    let parent = value ? map.get(value)?.parent_id ?? null : null;
    while (parent) {
      next.add(parent);
      parent = map.get(parent)?.parent_id ?? null;
    }
    setExpanded(next);
  }, [open, value, flat]);

  const choose = (next: string | null) => {
    onChange(next);
    setOpen(false);
  };

  const handleCreated = async (created: KnowledgeCategory) => {
    // 创建后刷新分类树，并直接选中新分类
    await load();
    if (parentId) setExpanded((prev) => new Set(prev).add(parentId));
    setParentId(null);
    onChange(created.id);
    setOpen(false);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-haspopup="tree"
          className="flex h-10 w-full items-center justify-between gap-2 rounded border border-light-outline-variant bg-light-surface px-gutter-md py-2 text-left font-body text-body-sm text-light-on-surface outline-none transition-colors focus-visible:border-light-primary dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface dark:focus-visible:border-dark-primary"
        >
          <span className={`min-w-0 truncate ${value ? "" : "text-light-on-surface-variant dark:text-dark-on-surface-variant"}`}>
            {selectedLabel}
          </span>
          <Icon name="expand_more" size={16} className="shrink-0 text-light-outline dark:text-dark-outline" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-[260px] rounded-md border border-light-outline-variant bg-light-surface p-1.5 shadow-xl outline-none data-[state=open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container"
        >
          <div className="max-h-[240px] overflow-y-auto" role="tree" aria-label="分类选择">
            <button
              type="button"
              role="treeitem"
              aria-selected={value === null}
              onClick={() => choose(null)}
              className={`flex w-full items-center justify-between gap-2 rounded-sm px-1.5 py-1.5 font-label text-label-sm ${
                value === null
                  ? "text-light-primary dark:text-dark-primary"
                  : "text-light-on-surface hover:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
              }`}
            >
              <span>未分类</span>
              {value === null && <Icon name="check" size={14} className="shrink-0" />}
            </button>
            {loading ? (
              <p className="px-2 py-2 font-label text-label-sm text-light-outline dark:text-dark-outline">加载分类…</p>
            ) : categories.length === 0 ? (
              <p className="px-2 py-2 font-label text-label-sm text-light-outline dark:text-dark-outline">暂无分类，可在下方新建</p>
            ) : (
              <CategoryTreeNodes
                nodes={categories}
                value={value}
                expanded={expanded}
                onToggle={(id) =>
                  setExpanded((prev) => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
                onChoose={choose}
                onCreateChild={setParentId}
              />
            )}
          </div>
          <CategoryCreateForm
            categories={categories}
            parentId={parentId}
            onClearParent={() => setParentId(null)}
            onCreated={(cat) => void handleCreated(cat)}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
