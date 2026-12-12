import type {
  ContextCategory,
  ContextItem,
  ContextItemDetail as ItemDetailData,
} from "../../../lib/context";
import { CATEGORY_DOT, durationLabel, tokenLabel } from "../../../lib/contextInsight";
import Icon from "../../ui/Icon";
import { EmptyText } from "../../ui/kit";
import ContextItemDetail from "./ContextItemDetail";
type Props = {
  categories: ContextCategory[];
  openKey: string | null;
  activeItem: ContextItem | null;
  itemDetail: ItemDetailData | null;
  itemLoading: boolean;
  itemError: string | null;
  onToggle: (key: string) => void;
  onItem: (item: ContextItem) => void;
};

/** 分类折叠列表：展开后才显示条目，点击条目交给容器回源。 */
export default function ContextCategoryList({
  categories,
  openKey,
  activeItem,
  itemDetail,
  itemLoading,
  itemError,
  onToggle,
  onItem,
}: Props) {
  const visible = categories.filter((item) => item.tokens > 0 || item.items.length > 0);
  if (visible.length === 0) return <EmptyText>这一轮没有记录到上下文条目。</EmptyText>;
  return (
    <div className="flex flex-col gap-1">
      {visible.map((category) => {
        const open = category.key === openKey;
        return (
          <div
            key={category.key}
            className="overflow-hidden rounded-sm border border-light-outline-variant dark:border-dark-outline-variant"
          >
            <button
              type="button"
              aria-expanded={open}
              onClick={() => onToggle(category.key)}
              className="flex w-full items-center gap-gutter-sm bg-light-surface-container-low px-gutter-sm py-2 text-left hover:bg-light-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-light-primary dark:bg-dark-surface-container-low dark:hover:bg-dark-surface-container-high dark:focus-visible:outline-dark-primary"
            >
              <Icon
                name={open ? "expand_less" : "expand_more"}
                size={15}
                className="shrink-0 text-light-outline dark:text-dark-outline"
              />
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${CATEGORY_DOT[category.key] ?? CATEGORY_DOT.overhead}`} />
              <span className="min-w-0 flex-1 truncate font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                {category.label}
                {category.items.length > 1 && <span className="text-light-outline dark:text-dark-outline"> · {category.items.length} 项</span>}
              </span>
              <span className="shrink-0 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                {tokenLabel(category.tokens)}
              </span>
            </button>
            {open && category.items.length === 1 && (
              <div className="border-t border-light-outline-variant p-gutter-sm dark:border-dark-outline-variant">
                <ContextItemDetail
                  item={category.items[0]}
                  detail={activeItem?.id === category.items[0].id ? itemDetail : null}
                  loading={itemLoading}
                  error={itemError}
                />
              </div>
            )}
            {open && category.items.length > 1 && (
              <div className="border-t border-light-outline-variant dark:border-dark-outline-variant">
                {category.items.map((item) => (
                    <div key={item.id}>
                      <button
                        type="button"
                        onClick={() => onItem(item)}
                        className={`flex w-full flex-col gap-1 border-b border-light-outline-variant px-gutter-sm py-2 text-left last:border-0 hover:bg-light-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-light-primary dark:border-dark-outline-variant dark:hover:bg-dark-surface-container-high dark:focus-visible:outline-dark-primary ${
                          activeItem?.id === item.id ? "bg-light-primary-container dark:bg-dark-primary-container" : ""
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Icon
                            name={activeItem?.id === item.id ? "expand_less" : "expand_more"}
                            size={15}
                            className="shrink-0 text-light-outline dark:text-dark-outline"
                          />
                          <span className="min-w-0 flex-1 truncate font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                            {item.title}
                            {item.type === "tool_result" && item.elapsed_ms != null && (
                              <span className="text-light-outline dark:text-dark-outline">
                                {" "}· {durationLabel(item.elapsed_ms)}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                            {tokenLabel(item.tokens)}
                          </span>
                        </span>
                      </button>
                      {activeItem?.id === item.id && (
                        <div className="px-gutter-sm pb-gutter-sm">
                          <ContextItemDetail
                            item={activeItem}
                            detail={itemDetail}
                            loading={itemLoading}
                            error={itemError}
                          />
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
