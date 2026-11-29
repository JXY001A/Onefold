import { useState } from "react";
import { CATEGORY_BUCKETS, SUBCATEGORY_FILTERS } from "../../lib/memoryCategories";
import Chip from "../ui/chip";
import { TextInput } from "../ui/form";
import Icon from "../ui/Icon";
import SelectField, { type SelectOption } from "../ui/select";

/** 记忆中心的筛选状态（页面持有，工具栏只负责展示与回调）。 */
export type MemoryFilters = {
  search: string;
  status: "all" | "active" | "inactive";
  type: "all" | "note" | "card";
  sort: "updated" | "created" | "citations";
  /** 'all' | 6 大桶标签 | 细分原分类 */
  category: string;
};

type Props = {
  filters: MemoryFilters;
  onChange: (patch: Partial<MemoryFilters>) => void;
};

// 三个筛选器的下拉选项（集中管理，label 沿用设计稿文案）
const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "状态：全部" },
  { value: "active", label: "已激活" },
  { value: "inactive", label: "已停用" },
];

const TYPE_OPTIONS: SelectOption[] = [
  { value: "all", label: "类型：全部" },
  { value: "note", label: "笔记记忆" },
  { value: "card", label: "卡片记忆" },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: "updated", label: "排序：最近更新" },
  { value: "created", label: "排序：创建时间" },
  { value: "citations", label: "排序：引用次数" },
];

/** 工具栏：搜索 + 状态/类型/排序 + 分类 pills（6 大桶，「更多」展开细分，可收起）。 */
export default function MemoryToolbar({ filters, onChange }: Props) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex flex-col gap-gutter-sm rounded border border-dark-outline-variant bg-dark-surface-container-low p-gutter-md">
      {/* 第一行：搜索 + 三个下拉 */}
      <div className="flex flex-col gap-gutter-sm md:flex-row md:items-center">
        <div className="relative min-w-[200px] flex-1">
          <Icon
            name="search"
            size={18}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dark-outline"
          />
          <TextInput
            type="text"
            value={filters.search}
            onChange={(e) => onChange({ search: e.target.value })}
            placeholder="搜索记忆内容..."
            className="!h-auto !border-dark-outline-variant !bg-dark-surface !py-1.5 pl-9 pr-3"
          />
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          <SelectField
            label="状态筛选"
            value={filters.status}
            options={STATUS_OPTIONS}
            onChange={(v) => onChange({ status: v as MemoryFilters["status"] })}
          />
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
        <div className="flex flex-wrap items-center gap-gutter-xs border-t border-dark-outline-variant pt-gutter-sm">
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
