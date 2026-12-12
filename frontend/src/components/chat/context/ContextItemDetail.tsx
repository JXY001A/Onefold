import type { ContextItem, ContextItemDetail as Detail } from "../../../lib/context";
import { EmptyText } from "../../ui/kit";
import ToolSchemaView from "./ToolSchemaView";

type Props = {
  item: ContextItem | null;
  detail: Detail | null;
  loading: boolean;
  error: string | null;
};

/** 条目正文：不重复条目标题或类型徽章，直接展开正文。 */
export default function ContextItemDetail({ item, detail, loading, error }: Props) {
  if (!item) {
    return <EmptyText>展开分类里的条目，查看正文。</EmptyText>;
  }
  const content = detail?.content || item.content || item.preview || "";
  if (loading) {
    return <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">加载正文…</p>;
  }
  if (error) {
    return <p className="font-label text-label-sm text-light-error dark:text-dark-error">{error}</p>;
  }
  const boxClass =
    "max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-sm border border-light-outline-variant bg-light-surface p-gutter-sm font-body text-label-sm text-light-on-surface dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface";
  return (
    <section className="flex flex-col gap-gutter-sm">
      {detail && !detail.source_alive && (
        <p className="font-label text-label-sm text-light-warning dark:text-dark-warning">
          来源已删除，仅显示快照预览
        </p>
      )}
      {item.type === "tool_result" ? (
        <div className="flex flex-col gap-gutter-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-sm bg-light-surface-container-high px-1.5 py-0.5 font-label text-label-sm text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
              工具
            </span>
            <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">
              {item.tool_name || "工具结果"}
            </span>
          </div>
          {item.tool_args && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">调用参数</span>
              <pre className={boxClass}>{item.tool_args}</pre>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">结果</span>
            <pre className={boxClass}>{content || "没有可展示的正文。"}</pre>
          </div>
        </div>
      ) : item.type === "tool" ? (
        <ToolSchemaView text={content} />
      ) : (
        <pre className={boxClass}>{content || "没有可展示的正文。"}</pre>
      )}
    </section>
  );
}
