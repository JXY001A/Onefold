import type { ReactNode } from "react";
import type { ContextItem, ContextItemDetail as Detail } from "../../../lib/context";
import { formatJson } from "../../../lib/contextInsight";
import CopyButton from "../../common/CopyButton";
import MarkdownContent from "../../common/MarkdownContent";
import { EmptyText } from "../../ui/kit";
import ToolSchemaView from "./ToolSchemaView";

type Props = {
  item: ContextItem | null;
  detail: Detail | null;
  loading: boolean;
  error: string | null;
};

const MARKDOWN_TYPES = new Set([
  "user", "current_query", "assistant", "system", "memory", "skill", "chunk", "status", "conversation_summary",
]);

const BOX =
  "rounded-sm border border-light-outline-variant bg-light-surface-container-low p-gutter-sm dark:border-dark-outline-variant dark:bg-dark-surface-container-low";
const PRE =
  "whitespace-pre-wrap break-words font-mono text-mono-sm leading-relaxed text-light-on-surface dark:text-dark-on-surface";

const COPY_OVERLAY =
  "absolute right-1.5 top-1.5 z-10 bg-light-surface/95 shadow-sm backdrop-blur-sm dark:bg-dark-surface/95";

/** 设计稿里的分块：小标题 + 内容框；复制按钮悬浮在内容框右上角。 */
function Block({ label, copyText, children }: { label: string; copyText: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">{label}</span>
      <div className="relative">
        <CopyButton text={copyText} label={`复制${label}`} className={COPY_OVERLAY} />
        {children}
      </div>
    </div>
  );
}

/** 条目正文：文本走 Markdown/等宽排版，工具结果展示调用参数与结果分块。 */
export default function ContextItemDetail({ item, detail, loading, error }: Props) {
  if (!item) return <EmptyText>展开分类里的条目，查看正文。</EmptyText>;
  const content = detail?.content || item.content || item.preview || "";
  if (loading && !content) {
    return <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">加载正文…</p>;
  }
  if (error) {
    return <p className="font-label text-label-sm text-light-error-strong dark:text-dark-error">{error}</p>;
  }
  const warning = detail && !detail.source_alive ? (
    <p className="font-label text-label-sm text-light-warning-strong dark:text-dark-warning">
      来源已删除，仅显示快照预览
    </p>
  ) : null;
  const args = formatJson(item.tool_args);

  if (item.type === "tool_result") {
    return (
      <div className="flex flex-col gap-gutter-sm">
        {warning}
        {args && (
          <Block label="调用参数" copyText={args}>
            <pre className={`${BOX} ${PRE} pr-10`}>{args}</pre>
          </Block>
        )}
        <Block label="结果" copyText={content || "没有可展示的正文。"}>
          <pre className={`${BOX} ${PRE} pr-10`}>{content || "没有可展示的正文。"}</pre>
        </Block>
      </div>
    );
  }

  if (item.type === "tool") {
    const schema = formatJson(content);
    return (
      <div className="flex flex-col gap-gutter-sm">
        {warning}
        <Block label="工具结构" copyText={schema}>
          <div className={`${BOX} pr-10`}>
            <ToolSchemaView text={schema} />
          </div>
        </Block>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-sm">
      {warning}
      {MARKDOWN_TYPES.has(item.type) ? (
        <div className={`${BOX} chat-report font-body text-label-sm`}>
          <MarkdownContent content={content || "没有可展示的正文。"} />
        </div>
      ) : (
        <pre className={`${BOX} ${PRE}`}>{content || "没有可展示的正文。"}</pre>
      )}
    </div>
  );
}
