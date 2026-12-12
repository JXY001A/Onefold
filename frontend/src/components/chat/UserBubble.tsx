import { useId, useLayoutEffect, useRef, useState } from "react";
import Button from "../ui/button";
import Icon from "../ui/Icon";

/** 折叠高度：约 6 行正文（body-md 行高 27px），超过后默认收起 */
const COLLAPSED_MAX_HEIGHT = 162;

type Props = {
  content: string;
};

/** 用户提问气泡：主题淡色胶囊；超长内容默认折叠，提供手动展开/收起。 */
export default function UserBubble({ content }: Props) {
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

  return (
    <div
      className={`flex max-w-[80%] flex-col bg-light-primary-container px-gutter-xl py-gutter-md dark:bg-dark-primary-container ${
        // 展开后内容很高，胶囊两端会出现大弧形切角，改用常规圆角保证长文可读
        expanded ? "rounded-lg" : "rounded-full"
      }`}
    >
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
  );
}
