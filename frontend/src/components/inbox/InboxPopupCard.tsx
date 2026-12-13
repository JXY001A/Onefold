import { useEffect, useRef, useState } from "react";
import type { InboxItem } from "../../lib/inbox";
import { inboxKind } from "../../lib/inboxKinds";
import Icon from "../ui/Icon";

const POPUP_MS = 8000;

type Props = {
  item: InboxItem;
  onOpen: () => void;
  onClose: () => void;
};

/** 右上角消息卡：8 秒关闭，悬停/聚焦暂停；自动关闭不等于已读。 */
export default function InboxPopupCard({ item, onOpen, onClose }: Props) {
  const [paused, setPaused] = useState(false);
  const remaining = useRef(POPUP_MS);
  const kind = inboxKind(item.type);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = window.setTimeout(onClose, remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [paused, onClose, item.id]);

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto w-[320px] rounded-md border border-light-outline-variant bg-light-surface p-gutter-md shadow-lg dark:border-dark-outline-variant dark:bg-dark-surface-container"
    >
      <div className="flex items-start gap-gutter-sm">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-light-primary-container text-light-primary dark:bg-dark-primary-container dark:text-dark-primary">
          <Icon name={kind.icon} size={16} />
        </span>
        <button type="button" className="min-w-0 flex-1 text-left" onClick={onOpen}>
          <span className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            {item.title}
          </span>
          <span className="mt-0.5 block truncate font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {item.body}
          </span>
          <span className="mt-1 block font-label text-label-sm text-light-primary dark:text-dark-primary">
            查看
          </span>
        </button>
        <button
          type="button"
          aria-label="关闭消息提醒"
          onClick={onClose}
          className="shrink-0 rounded p-0.5 text-light-outline hover:text-light-on-surface dark:text-dark-outline dark:hover:text-dark-on-surface"
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </div>
  );
}
