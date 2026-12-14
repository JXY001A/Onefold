import type { ReactNode } from "react";
import type { ContextItem, ContextItemDetail as Detail } from "../../../lib/context";
import { formatJson } from "../../../lib/contextInsight";
import { EmptyText } from "../../ui/kit";
import CopyButton from "../../common/CopyButton";
import Icon from "../../ui/Icon";
import MarkdownContent from "../../common/MarkdownContent";
import ToolSchemaView from "./ToolSchemaView";

type Props = {
  item: ContextItem | null;
  detail: Detail | null;
  loading: boolean;
  error: string | null;
};

const COPY_LABELS: Record<string, string> = {
  user: "复制问题",
  current_query: "复制问题",
  assistant: "复制回答",
  system: "复制提示词",
  memory: "复制记忆",
  skill: "复制技能",
  chunk: "复制片段",
  status: "复制状态",
};

const MARKDOWN_TYPES = new Set([
  "user", "assistant", "system", "memory", "skill", "chunk", "status", "conversation_summary",
]);

const COPY_OVERLAY =
  "absolute right-1.5 top-1.5 z-10 bg-light-surface/95 shadow-sm backdrop-blur-sm dark:bg-dark-surface/95";

/** 内容框右上角的悬浮复制按钮，滚动正文时保持可见。 */
function CopyBox({ text, label, children }: { text: string; label: string; children: ReactNode }) {
  return (
    <div className="relative">
      <CopyButton text={text} label={label} className={COPY_OVERLAY} />
      {children}
    </div>
  );
}

/** 条目正文：Markdown 类型走排版渲染，其余保持等宽文本。 */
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
    "max-h-[360px] overflow-auto rounded-sm border border-light-outline-variant bg-light-surface p-gutter-sm pr-10 font-body text-label-sm text-light-on-surface dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface";
  const preClass = `${boxClass} whitespace-pre-wrap break-words`;
  const markdown = MARKDOWN_TYPES.has(item.type);
  const args = formatJson(item.tool_args);
  return (
    <section className="flex flex-col gap-gutter-sm">
      {detail && !detail.source_alive && (
        <p className="font-label text-label-sm text-light-warning dark:text-dark-warning">
          来源已删除，仅显示快照预览
        </p>
      )}
      {item.type === "tool_result" ? (
        <div className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm rounded-sm border border-light-outline-variant bg-light-surface-container-low px-gutter-sm py-1.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
            <span className="flex min-w-0 items-center gap-1.5 font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
              <Icon name="build" size={14} className="shrink-0 text-light-primary dark:text-dark-primary" />
              <span className="truncate font-mono">{item.tool_name || item.title}</span>
            </span>
            {item.tool_call_id && (
              <span className="max-w-[45%] shrink-0 truncate font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                {item.tool_call_id}
              </span>
            )}
          </div>
          {args && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">调用参数</span>
              <CopyBox text={args} label="复制调用参数">
                <pre className={`${preClass} font-mono`}>{args}</pre>
              </CopyBox>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">结果</span>
            <CopyBox text={content} label="复制工具结果">
              <pre className={preClass}>{content || "没有可展示的正文。"}</pre>
            </CopyBox>
          </div>
        </div>
      ) : item.type === "tool" ? (
        <div className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">工具结构</span>
          <div className="relative pr-8">
            <CopyButton text={formatJson(content)} label="复制工具结构" className={COPY_OVERLAY} />
            <ToolSchemaView text={formatJson(content)} />
          </div>
        </div>
      ) : (
        <CopyBox text={content} label={COPY_LABELS[item.type] ?? "复制正文"}>
          {markdown ? (
            <div className={`${boxClass} chat-report`}>
              <MarkdownContent content={content || "没有可展示的正文。"} />
            </div>
          ) : (
            <pre className={preClass}>{content || "没有可展示的正文。"}</pre>
          )}
        </CopyBox>
      )}
    </section>
  );
}
