import { memo, useMemo, useState } from "react";
import type { RunActivity as RunActivityState } from "../../lib/activity";
import type { ChatMessage } from "../../lib/chat";
import MarkdownContent from "../common/MarkdownContent";
import StreamingMarkdown from "../common/StreamingMarkdown";
import CitationBadges from "./CitationBadges";
import AgentEditCard from "../knowledge/AgentEditCard";
import KnowledgeActionCard from "../knowledge/KnowledgeActionCard";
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
  /** 当前轮的实时活动状态（仅最后一条助手消息使用） */
  activity?: RunActivityState | null;
  running?: boolean;
};

/** 单条消息：提问卡 / 专注问题行；助手报告按设计稿编辑式排版（无核心结论标记则不套竖线）。 */
function MessageItem({ message, focus = false, expanded = false, showCaret = false, activity = null, running = false }: Props) {
  const [open, setOpen] = useState(false);
  const tools = (message.tools ?? []).filter((tool) => tool.name !== "todo_write");
  const citations = message.citations ?? [];
  const parts = useMemo(() => message.parts ?? [], [message.parts]);
  const files = useMemo(
    () => parts.flatMap((part) => (part.type === "file" ? [part.file] : [])),
    [parts],
  );
  // 交互组件只在本轮输出完成后出现：流式过程中隐藏，避免按钮提前可点、布局跳动
  const interactiveReady = !running && !showCaret;
  const actionCards = tools
    .filter((tool) => tool.status === "ok" && tool.data?.kind === "knowledge_confirmation" && tool.data.action_id)
    .filter((tool, index, list) => list.findIndex((item) => item.data?.action_id === tool.data?.action_id) === index);
  const draftCards = tools
    .filter((tool) => tool.status === "ok" && tool.data?.kind === "knowledge_page_draft" && tool.data.version_id)
    .filter((tool, index, list) => list.findIndex((item) => item.data?.version_id === tool.data?.version_id) === index);
  const lastTextIndex = parts.reduce(
    (index, part, current) => (part.type === "text" ? current : index),
    -1,
  );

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
          {files.length > 0 && (
            <div className="mt-gutter-xs flex flex-col gap-gutter-xs">
              {files.map((file, index) => (
                <MessageFileCard key={`${file.id}-${index}`} file={file} />
              ))}
            </div>
          )}
        </div>
      );
    }
    return (
      // 用户消息：右对齐胶囊气泡，主题淡色容器（primary-container）底，柔和区别于助手排版
      <div className="flex justify-end">
        <UserBubble content={message.content} files={files} knowledge={message.knowledge} />
      </div>
    );
  }

  return (
    <article className="flex flex-col gap-gutter-md">
      {/* 专注/展开画布按设计稿不显示过程卡与提问卡 */}
      {!focus && !expanded && (
        <RetrievalStatus
          tools={tools}
          activity={activity}
          running={running}
          onOpenDetails={() => setOpen(true)}
        />
      )}

      <div className="chat-report font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
        {parts.length > 0 ? (
          <div className="flex flex-col gap-gutter-md">
            {parts.map((part, index) =>
              part.type === "text" ? (
                showCaret && index === lastTextIndex ? (
                  <StreamingMarkdown key={`text-${index}`} content={part.text} files={files} />
                ) : (
                  <MarkdownContent key={`text-${index}`} content={part.text} files={files} />
                )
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
            {showCaret ? (
              <StreamingMarkdown content={message.content} />
            ) : (
              <MarkdownContent content={message.content} />
            )}
            {message.content === "" && showCaret && <span className="of-caret" />}
          </>
        )}
      </div>

      {interactiveReady && actionCards.length > 0 && (
        <div className="flex flex-col gap-gutter-sm animate-context-fade-in">
          {actionCards.map((tool) => (
            <KnowledgeActionCard key={tool.id} data={tool.data} />
          ))}
        </div>
      )}

      {interactiveReady && draftCards.length > 0 && (
        <div className="flex flex-col gap-gutter-sm animate-context-fade-in">
          {draftCards.map((tool) => (
            <AgentEditCard key={tool.id} data={tool.data} />
          ))}
        </div>
      )}

      <CitationBadges citations={citations} />

      {open && tools.length > 0 && <ToolDrawer tools={tools} onClose={() => setOpen(false)} />}
    </article>
  );
}

export default memo(MessageItem);
