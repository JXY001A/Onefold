import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { inboxKind } from "../../lib/inboxKinds";
import { useInbox } from "../../store/inbox";
import InboxPopupCard from "./InboxPopupCard";

/** 右上角消息栈：点击进入目标页并标记已读；自动关闭只隐藏。 */
export default function InboxPopupStack() {
  const popups = useInbox((state) => state.popups);
  const dismiss = useInbox((state) => state.dismissPopup);
  const markRead = useInbox((state) => state.markRead);
  const navigate = useNavigate();

  const open = useCallback(
    (id: string) => {
      const item = popups.find((entry) => entry.id === id);
      if (!item) return;
      void markRead([id]);
      const target = inboxKind(item.type).target?.(item);
      navigate(target || "/inbox");
    },
    [markRead, navigate, popups],
  );

  if (popups.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-40 flex flex-col gap-2">
      {popups.map((item) => (
        <InboxPopupCard
          key={item.id}
          item={item}
          onOpen={() => open(item.id)}
          onClose={() => dismiss(item.id)}
        />
      ))}
    </div>
  );
}
