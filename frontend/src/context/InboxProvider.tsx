import type { ReactNode } from "react";
import { useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { useInboxStream } from "../hooks/useInboxStream";
import { useInbox } from "../store/inbox";
import InboxPopupStack from "../components/inbox/InboxPopupStack";

function ownerOf(me: { id: string; kind: string } | null): string | null {
  return me ? `${me.kind}:${me.id}` : null;
}

/** 消息盒子全局壳：身份就绪后建立 SSE，所有页面共享未读数。 */
export default function InboxProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const ownerKey = ownerOf(me);
  const setOwner = useInbox((state) => state.setOwner);

  useEffect(() => {
    setOwner(ownerKey);
  }, [ownerKey, setOwner]);

  useInboxStream(ownerKey);
  return (
    <>
      {children}
      <InboxPopupStack />
    </>
  );
}
