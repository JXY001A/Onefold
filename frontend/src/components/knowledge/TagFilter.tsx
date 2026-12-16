import * as Popover from "@radix-ui/react-popover";
import { useEffect, useMemo, useState } from "react";
import type { KnowledgeTag } from "../../lib/knowledge";
import Button from "../ui/button";
import { TextInput } from "../ui/form";
import Icon from "../ui/Icon";

type Props = {
  tags: KnowledgeTag[];
  value: string;
  onChange: (tag: string) => void;
};

/** 紧凑标签筛选：Radix Popover 负责定位/外部点击/Esc/焦点管理，面板内支持搜索与单列选项。 */
export default function TagFilter({ tags, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const input = document.getElementById("knowledge-tag-filter-search") as HTMLInputElement | null;
      input?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tags;
    return tags.filter((tag) => tag.name.toLowerCase().includes(q));
  }, [tags, query]);

  const choose = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  const optionClass = (active: boolean) =>
    `!h-auto w-full !justify-between gap-2 !rounded-sm !px-2 !py-1.5 !text-label-sm ${
      active
        ? "!text-light-primary dark:!text-dark-primary"
        : "hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"
    }`;

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="secondary"
          size="sm"
          title="按标签筛选"
          className="!h-7 min-w-[96px] max-w-[160px] !justify-between gap-1.5 !rounded-sm !py-0 !pl-2 !pr-1.5 !text-label-sm"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Icon name="label" size={14} className="shrink-0 text-light-outline dark:text-dark-outline" />
            <span className="truncate">{value ? `#${value}` : "全部标签"}</span>
          </span>
          <Icon name="expand_more" size={15} className="shrink-0 text-light-outline dark:text-dark-outline" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-50 w-[220px] rounded border border-light-outline-variant bg-light-surface p-1 shadow-xl outline-none data-[state=open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container"
        >
          <div className="relative mb-1">
            <Icon name="search" size={13} className="pointer-events-none absolute left-2 top-1/2 z-10 -translate-y-1/2 text-light-outline dark:text-dark-outline" />
            <TextInput
              id="knowledge-tag-filter-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索标签…"
              aria-label="搜索标签"
              className="!h-7 !rounded-sm !pl-7 !text-label-sm"
            />
          </div>
          <div className="flex max-h-[168px] flex-col overflow-y-auto">
            {!query.trim() && (
              <Button variant="ghost" size="sm" onClick={() => choose("")} className={optionClass(!value)}>
                <span>全部标签</span>
                {!value && <Icon name="check" size={15} className="shrink-0" />}
              </Button>
            )}
            {filtered.map((tag) => {
              const active = value === tag.name;
              return (
                <Button key={tag.id} variant="ghost" size="sm" onClick={() => choose(active ? "" : tag.name)} className={optionClass(active)}>
                  <span className="min-w-0 truncate">#{tag.name}</span>
                  {active && <Icon name="check" size={15} className="shrink-0" />}
                </Button>
              );
            })}
            {filtered.length === 0 && (
              <p className="px-2 py-2 font-label text-label-sm text-light-outline dark:text-dark-outline">没有匹配的标签</p>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
