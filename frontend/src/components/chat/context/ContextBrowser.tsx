import { useEffect, useState } from "react";
import { useContextItems } from "../../../hooks/useContextItem";
import type { ContextCategory, ContextItem } from "../../../lib/context";
import { tokenLabel } from "../../../lib/contextInsight";
import type { ContextMode } from "../../../lib/contextTimeline";
import { EmptyText } from "../../ui/kit";
import ContextCategoryList from "./ContextCategoryList";
import ContextItemModal from "./ContextItemModal";

type Props = {
  categories: ContextCategory[];
  mode: ContextMode;
  turnNo: number;
  resetKey: string;
  runId: string | null;
  step: number | null;
  emptyText: string;
};

/** 上下文浏览器卡：分类与条目列表 + 单条全屏弹窗，正文按需回源并缓存。 */
export default function ContextBrowser({ categories, mode, turnNo, resetKey, runId, step, emptyText }: Props) {
  const items = useContextItems(runId, step);
  const [modal, setModal] = useState<{ item: ContextItem; label: string } | null>(null);
  const total = categories.reduce((sum, category) => sum + category.tokens, 0);
  const hasTools = categories.some((category) => category.key === "tool_results" && category.tokens > 0);

  useEffect(() => setModal(null), [resetKey]);

  const openModal = (item: ContextItem, label: string) => {
    setModal({ item, label });
    // 已携带正文的条目（如压缩摘要）无需回源快照
    if (!item.content) void items.load(item);
  };

  return (
    <section className="flex flex-col gap-gutter-sm">
      <div className="flex flex-wrap items-baseline gap-gutter-sm">
        <span className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">
          上下文浏览器
        </span>
        <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
          第 {turnNo} 轮 · {mode === "total" ? "累计" : "增量"}
        </span>
        {categories.length > 0 && (
          <span className="ml-auto font-label text-label-sm text-light-outline dark:text-dark-outline">
            合计 {tokenLabel(total)}
          </span>
        )}
      </div>

      {categories.length === 0 ? (
        <EmptyText>{emptyText}</EmptyText>
      ) : (
        <>
          <div key={resetKey} className="animate-context-fade-in">
            <ContextCategoryList
              categories={categories}
              resetKey={resetKey}
              detailOf={items.detailOf}
              isLoading={items.isLoading}
              errorOf={items.errorOf}
              onLoad={(item) => void items.load(item)}
              onFullscreen={openModal}
            />
          </div>
          {mode === "delta" && !hasTools && (
            <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">本轮未调用工具</p>
          )}
        </>
      )}

      <ContextItemModal
        item={modal?.item ?? null}
        categoryLabel={modal?.label ?? ""}
        detail={modal ? items.detailOf(modal.item) : null}
        loading={modal ? items.isLoading(modal.item) : false}
        error={modal ? items.errorOf(modal.item) : null}
        onClose={() => setModal(null)}
      />
    </section>
  );
}
