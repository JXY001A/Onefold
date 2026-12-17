import { useState } from "react";
import { CATEGORY_BUCKETS, SUBCATEGORY_FILTERS } from "../../lib/memoryCategories";
import Chip from "../ui/chip";
import { TextInput } from "../ui/form";
import Icon from "../ui/Icon";
import SelectField, { type SelectOption } from "../ui/select";

/** 记忆中心的筛选状态（页面持有，工具栏只负责展示与回调）。 */
export type MemoryFilters = {
  search: string;
  type: "all" | "note" | "card";
  sort: "updated" | "created" | "citations";
  /** 'all' | 6 大桶标签 | 细分原分类 */
  category: string;
};

type Props = {
  filters: MemoryFilters;
  onChange: (patch: Partial<MemoryFilters>) => void;
};

const TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "类型：全部" },
  { value: "note", label: "笔记记忆" },
  { value: "card", label: "卡片记忆" },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: "updated", label: "排序：最近更新" },
  { value: "created", label: "排序：创建时间" },
  { value: "citations", label: "排序：被采用次数" },
];

/** 工具栏：搜索 + 类型/排序 + 分类 pills（6 大桶，「更多」展开细分，可收起）。 */
export default function MemoryToolbar({ filters, onChange }: Props) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex flex-col gap-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low p-gutter-md dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
      {/* 第一行：搜索 + 类型/排序下拉 */}
      <div className="flex flex-col gap-gutter-sm md:flex-row md:items-center">
        <div className="relative min-w-[200px] flex-1">
          <Icon
            name="search"
            size={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-light-outline dark:text-dark-outline"
          />
          <TextInput
            type="text"
            value={filters.search}
            onChange={(e) => onChange({ search: e.target.value })}
            placeholder="搜索记忆内容..."
            className="!h-auto !border-light-outline-variant !bg-light-surface !py-1.5 pl-9 pr-3 dark:!border-dark-outline-variant dark:!bg-dark-surface"
          />
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <SelectField
            label="记忆类型筛选"
            value={filters.type}
            options={TYPE_OPTIONS}
            onChange={(v) => onChange({ type: v as MemoryFilters["type"] })}
          />
          <SelectField
            label="排序方式"
            value={filters.sort}
            options={SORT_OPTIONS}
            onChange={(v) => onChange({ sort: v as MemoryFilters["sort"] })}
          />
        </div>
      </div>

      {/* 第二行：分类 pills */}
      <div className="flex flex-wrap items-center gap-gutter-xs" role="group" aria-label="记忆分类筛选">
        <Chip active={filters.category === "all"} onClick={() => onChange({ category: "all" })}>
          全部
        </Chip>
        {CATEGORY_BUCKETS.map((bucket) => (
          <Chip
            key={bucket.label}
            active={filters.category === bucket.label}
            onClick={() => onChange({ category: bucket.label })}
          >
            {bucket.label}
          </Chip>
        ))}
        <Chip active={false} ariaExpanded={expanded} onClick={() => setExpanded((v) => !v)} className="inline-flex items-center gap-0.5">
          {expanded ? "收起" : "更多"}
          <Icon name={expanded ? "expand_less" : "expand_more"} size={14} />
        </Chip>
      </div>

      {/* 「更多」展开：细分原分类 */}
      {expanded && (
        <div className="flex flex-wrap items-center gap-gutter-xs border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
          {SUBCATEGORY_FILTERS.map((sub) => (
            <Chip key={sub} active={filters.category === sub} onClick={() => onChange({ category: sub })}>
              {sub}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}
