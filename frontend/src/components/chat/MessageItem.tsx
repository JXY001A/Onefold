import { useState } from "react";
import type { ChatMessage } from "../../lib/chat";
import MarkdownContent from "../common/MarkdownContent";
import CitationBadges from "./CitationBadges";
import MessageFileCard from "./MessageFileCard";
import RetrievalStatus from "./RetrievalStatus";
import ToolDrawer from "./ToolDrawer";
import UserBubble from "./UserBubble";

type Props = {
  message: ChatMessage;
  /** 专注态：问题显示为上下文行，不显示提问卡 */
  focus?: boolean;
  /** 检查器展开态：画布不显示提问卡 */
  expanded?: boolean;
  /** 当前轮是否仍在流式生成；停止后不再显示光标 */
  showCaret?: boolean;
};

/** 单条消息：提问卡 / 专注问题行；助手报告按设计稿编辑式排版（无核心结论标记则不套竖线）。 */
export default function MessageItem({ message, focus = false, expanded = false, showCaret = false }: Props) {
  const [open, setOpen] = useState(false);
  const tools = (message.tools ?? []).filter((tool) => tool.name !== "todo_write");
  const citations = message.citations ?? [];
  const parts = message.parts ?? [];
  const files = parts.flatMap((part) => (part.type === "file" ? [part.file] : []));

  if (message.role === "user") {
    if (focus || expanded) {
      return (
        <div
          className={`border-b border-light-outline-variant dark:border-dark-outline-variant ${
            expanded ? "pb-gutter-sm" : "pb-gutter-md"
          }`}
        >
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">研究问题：</span>
          <span className="whitespace-pre-wrap font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{message.content}</span>
        </div>
      );
    }
    return (
      // 用户消息：右对齐胶囊气泡，主题淡色容器（primary-container）底，柔和区别于助手排版
      <div className="flex justify-end">
        <UserBubble content={message.content} />
      </div>
    );
  }

  return (
    <article className="flex flex-col gap-gutter-md">
      {/* 专注/展开画布按设计稿不显示检索卡与提问卡 */}
      {!focus && !expanded && <RetrievalStatus tools={tools} onOpenDetails={() => setOpen(true)} />}

      <div className="chat-report font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
        {parts.length > 0 ? (
          <div className="flex flex-col gap-gutter-md">
            {parts.map((part, index) =>
              part.type === "text" ? (
                <MarkdownContent key={`text-${index}`} content={part.text} files={files} />
              ) : (
                <MessageFileCard key={`file-${part.file.id}-${index}`} file={part.file} />
              ),
            )}
            {!parts.some((part) => part.type === "text" && part.text) && showCaret && (
              <span className="of-caret" />
            )}
          </div>
        ) : (
          <>
            <MarkdownContent content={message.content} />
            {message.content === "" && showCaret && <span className="of-caret" />}
          </>
        )}
      </div>

      <CitationBadges citations={citations} />

      {open && tools.length > 0 && <ToolDrawer tools={tools} onClose={() => setOpen(false)} />}
    </article>
  );
}
