import { useEffect, useState } from "react";
import type { ContextItem, ContextItemDetail as Detail } from "../../../lib/context";
import { contextItemBodyText, durationLabel, tokenLabel } from "../../../lib/contextInsight";
import CopyButton from "../../common/CopyButton";
import Button from "../../ui/button";
import Icon from "../../ui/Icon";
import ContextItemDetail from "./ContextItemDetail";

type Props = {
  item: ContextItem;
  detail: Detail | null;
  loading: boolean;
  error: string | null;
  onLoad: (item: ContextItem) => void;
  onFullscreen: (item: ContextItem) => void;
};

/** 单条上下文：文本直接展示正文；工具结果可展开参数/结果，均支持复制与全屏。 */
export default function ContextEntry({ item, detail, loading, error, onLoad, onFullscreen }: Props) {
  const collapsible = item.type === "tool_result" || item.type === "tool";
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [item.id]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !detail) onLoad(item);
  };

  const head = (
    <>
      <span className="shrink-0 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
        {item.title}
      </span>
      {item.type === "tool_result" && item.elapsed_ms != null && (
        <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">
          · {durationLabel(item.elapsed_ms)}
        </span>
      )}
    </>
  );

  return (
    <div className="border-t border-light-outline-variant first:border-t-0 dark:border-dark-outline-variant">
      <div className="flex items-center gap-gutter-xs py-1">
        {collapsible ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={toggle}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-gutter-xs py-1.5 text-left hover:bg-light-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-light-primary dark:hover:bg-dark-surface-container-high dark:focus-visible:outline-dark-primary"
          >
            <Icon
              name="chevron_right"
              size={15}
              className={`shrink-0 text-light-outline transition-transform duration-state-change dark:text-dark-outline ${open ? "rotate-90" : ""}`}
            />
            <span className="min-w-0 flex-1 truncate">{head}</span>
          </button>
        ) : (
          <span className="min-w-0 flex-1 truncate px-gutter-xs py-1.5 font-label text-label-sm">{head}</span>
        )}
        <span className="w-14 shrink-0 text-right font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {tokenLabel(item.tokens)}
        </span>
        <CopyButton text={contextItemBodyText(item, detail)} label="复制这条详情" />
        <Button
          variant="ghost"
          size="icon"
          aria-label="全屏查看这条详情"
          title="全屏查看这条详情"
          onClick={() => onFullscreen(item)}
          className="shrink-0 text-light-outline dark:text-dark-outline"
        >
          <Icon name="open_in_full" size={15} />
        </Button>
      </div>
      {(!collapsible || open) && (
        <div className="pb-gutter-sm pl-gutter-lg pr-gutter-xs">
          <ContextItemDetail item={item} detail={detail} loading={loading} error={error} />
        </div>
      )}
    </div>
  );
}
