import type { KeyboardEvent } from "react";
import type { MemoryItem } from "../../lib/memory";
import { bucketOf } from "../../lib/memoryCategories";
import { kindLabel, memoryDateTime } from "../../lib/memoryDisplay";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  item: MemoryItem;
  selected: boolean;
  /** 全局记忆关闭时整卡降透明度 */
  dimmed: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** 记忆中心列表卡：分类/类型/时间 + 正文 + 真实采用统计与操作。 */
export default function MemoryListItem({ item, selected, dimmed, onSelect, onEdit, onDelete }: Props) {
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <article
      id={`memory-item-${item.id}`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={`flex cursor-pointer flex-col gap-gutter-sm rounded border p-gutter-md transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary ${
        selected
          ? "border-light-primary bg-light-surface-container dark:border-dark-primary dark:bg-dark-surface-container"
          : "border-light-outline-variant bg-light-surface hover:bg-light-surface-container dark:border-dark-outline-variant dark:bg-dark-surface dark:hover:bg-dark-surface-container"
      } ${dimmed ? "opacity-75" : ""}`}
    >
      <div className="flex items-center justify-between gap-gutter-sm">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <span className="rounded-sm bg-light-primary-container px-2 py-0.5 font-label text-label-sm text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">
            {bucketOf(item.category)}
          </span>
          <span className="rounded-sm border border-light-outline-variant bg-light-surface-container-low px-2 py-0.5 font-label text-label-sm text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-on-surface-variant">
            {kindLabel(item.kind)}
          </span>
          {item.pinned && (
            <span className="rounded-sm border border-light-outline-variant px-2 py-0.5 font-label text-label-sm text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
              置顶
            </span>
          )}
          <span className="font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
            更新于 {memoryDateTime(item.updated_at)}
          </span>
        </div>
        <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
          提及 {item.mention_count} 次
        </span>
      </div>

      <p className="line-clamp-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">{item.text}</p>

      <div className="flex items-center justify-between gap-gutter-sm pt-0.5">
        <div className="flex flex-wrap items-center gap-gutter-md">
          <span
            className={`inline-flex items-center gap-1 font-mono text-mono-sm tabular-nums ${
              item.usage_count > 0 ? "text-light-primary dark:text-dark-primary" : "text-light-outline dark:text-dark-outline"
            }`}
          >
            <Icon name="format_quote" size={14} />
            {item.usage_count > 0 ? `被采用 ${item.usage_count} 次` : "尚未被采用"}
          </span>
          {item.last_used_at && (
            <span className="flex items-center gap-1 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
              最近采用 {memoryDateTime(item.last_used_at)}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-gutter-sm">
          <Button
            variant="ghost"
            size="xs"
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
          >
            编辑
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="text-light-error-strong dark:text-dark-error"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
          >
            删除
          </Button>
        </div>
      </div>
    </article>
  );
}
