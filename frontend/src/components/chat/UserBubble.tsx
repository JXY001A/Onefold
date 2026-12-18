import { useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { FileRef } from "../../lib/files";
import CopyButton from "../common/CopyButton";
import MessageFileCard from "./MessageFileCard";
import Button from "../ui/button";
import Icon from "../ui/Icon";

/** 折叠高度：约 6 行正文（body-md 行高 27px），超过后默认收起 */
const COLLAPSED_MAX_HEIGHT = 162;

type Props = {
  content: string;
  files?: FileRef[];
  knowledge?: { page_id: string; title: string }[];
  createdAt?: string;
};

/** 本地时区格式化为 YYYY-MM-DD HH:mm。 */
function formatMessageTime(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 用户提问气泡：主题淡色胶囊；超长内容默认折叠，可包含交互式文件组件。 */
export default function UserBubble({ content, files = [], knowledge = [], createdAt }: Props) {
  const textRef = useRef<HTMLParagraphElement>(null);
  const textId = useId();
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  // 内容或气泡宽度变化时重新测量；useLayoutEffect 避免首帧先撑开再折叠的闪动
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const measure = () => setOverflowing(el.scrollHeight > COLLAPSED_MAX_HEIGHT + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [content]);

  const collapsed = overflowing && !expanded;
  const timeText = formatMessageTime(createdAt);
  const editMessage = () => {
    if (!content) return;
    window.dispatchEvent(new CustomEvent("onefold:chat-edit", { detail: { content } }));
  };

  return (
    <div className="group flex max-w-[78%] flex-col items-end gap-1">
      <div className="flex min-w-0 flex-col gap-gutter-xs rounded bg-light-primary-container p-gutter-sm dark:bg-dark-primary-container">
      {content && (
        <div className="relative">
          <p
            id={textId}
            ref={textRef}
            style={collapsed ? { maxHeight: COLLAPSED_MAX_HEIGHT } : undefined}
            className={`whitespace-pre-wrap font-body text-body-md text-light-on-primary-container dark:text-dark-on-primary-container ${
              collapsed ? "overflow-hidden" : ""
            }`}
          >
            {content}
          </p>
          {collapsed && (
            // 底部渐隐：用气泡底色向上过渡，暗示仍有未展示内容
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-gutter-xl bg-gradient-to-t from-light-primary-container to-transparent dark:from-dark-primary-container" />
          )}
        </div>
      )}
      {knowledge.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {knowledge.map((item) => (
            <Link
              key={item.page_id}
              to={`/knowledge/pages/${item.page_id}`}
              className="inline-flex max-w-[240px] items-center gap-1 rounded-sm bg-light-primary/15 px-1.5 py-0.5 font-label text-label-xs text-light-on-primary-container hover:underline dark:bg-dark-primary/20 dark:text-dark-on-primary-container"
            >
              <Icon name="auto_stories" size={12} />
              <span className="truncate">{item.title}</span>
            </Link>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="flex min-w-[260px] flex-col gap-gutter-xs">
          {files.map((file, index) => (
            <MessageFileCard key={`${file.id}-${index}`} file={file} />
          ))}
        </div>
      )}
      {overflowing && (
        <Button
          variant="text"
          size="xs"
          aria-expanded={expanded}
          aria-controls={textId}
          onClick={() => setExpanded((value) => !value)}
          className="mt-gutter-xs self-end text-light-on-primary-container dark:text-dark-on-primary-container"
        >
          {expanded ? "收起" : "展开全文"}
          <Icon name={expanded ? "expand_less" : "expand_more"} size={15} />
        </Button>
      )}
      </div>
      {content && (
        <div className="flex items-center gap-1 px-1 text-light-outline opacity-0 pointer-events-none transition-opacity duration-150 group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto dark:text-dark-outline [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
          {timeText && (
            <span className="mr-0.5 font-label text-label-xs tabular-nums">{timeText}</span>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="编辑消息"
            title="编辑并重新发送"
            onClick={editMessage}
            className="text-light-outline hover:text-light-on-surface dark:text-dark-outline dark:hover:text-dark-on-surface"
          >
            <Icon name="edit" size={14} />
          </Button>
          <CopyButton text={content} label="复制消息内容" />
        </div>
      )}
    </div>
  );
}
