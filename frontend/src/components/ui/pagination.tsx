import Button from "./button";
import Icon from "./Icon";
import SelectField from "./select";

type Props = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  pageSizeOptions?: number[];
  /** 统计单位，如「位用户」「条记录」 */
  unit?: string;
  className?: string;
};

/** 生成带省略号的页码序列（总页数 ≤7 时全部展示）。 */
function pageItems(current: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  const pages = new Set<number>([1, totalPages, current - 1, current, current + 1]);
  if (current <= 4) {
    [2, 3, 4, 5].forEach((page) => pages.add(page));
  }
  if (current >= totalPages - 3) {
    [totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1].forEach((page) => pages.add(page));
  }
  const sorted = [...pages].filter((page) => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const result: Array<number | "ellipsis"> = [];
  let previous = 0;
  for (const page of sorted) {
    if (page - previous > 1) result.push("ellipsis");
    result.push(page);
    previous = page;
  }
  return result;
}

/** 后台通用分页：页码 + 上一页/下一页 + 每页条数切换。 */
export default function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  unit = "条",
  className,
}: Props) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), totalPages);
  const items = pageItems(current, totalPages);
  return (
    <div className={`flex flex-wrap items-center justify-between gap-gutter-sm ${className ?? ""}`}>
      <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
        共 {total} {unit} · 第 {current} / {totalPages} 页
      </span>
      <div className="flex flex-wrap items-center gap-gutter-sm">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="上一页"
            title="上一页"
            disabled={current <= 1}
            onClick={() => onPageChange(current - 1)}
          >
            <Icon name="chevron_left" size={16} />
          </Button>
          {items.map((item, index) =>
            typeof item === "number" ? (
              <Button
                key={item}
                variant={item === current ? "primary" : "ghost"}
                size="xs"
                aria-current={item === current ? "page" : undefined}
                aria-label={`第 ${item} 页`}
                onClick={() => onPageChange(item)}
                className="!h-7 !min-w-7 !rounded-sm !px-2 !py-0 tabular-nums"
              >
                {item}
              </Button>
            ) : (
              <span
                key={`ellipsis-${index}`}
                className="px-1 font-label text-label-sm text-light-outline dark:text-dark-outline"
              >
                …
              </span>
            ),
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="下一页"
            title="下一页"
            disabled={current >= totalPages}
            onClick={() => onPageChange(current + 1)}
          >
            <Icon name="chevron_right" size={16} />
          </Button>
        </div>
        <SelectField
          label="每页条数"
          value={String(pageSize)}
          options={pageSizeOptions.map((size) => ({ value: String(size), label: `每页 ${size} 条` }))}
          onChange={(value) => {
            const next = Number(value);
            if (next && next !== pageSize) {
              onPageSizeChange(next);
              onPageChange(1);
            }
          }}
          className="!h-7 !rounded-sm !py-0 !pl-2 !pr-1.5 !text-label-sm"
        />
      </div>
    </div>
  );
}
