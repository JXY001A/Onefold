import { useEffect, useState } from "react";
import { streamInbox } from "../lib/inbox";
import { useInbox } from "../store/inbox";

/** 全局消息 SSE：补齐历史、断线重连、页面可见性切换。 */
export function useInboxStream(ownerKey: string | null) {
  const [visible, setVisible] = useState(
    typeof document === "undefined" || document.visibilityState === "visible",
  );

  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  useEffect(() => {
    if (!ownerKey || !visible) return;
    let cancelled = false;
    let controller = new AbortController();
    let retry = 1000;

    const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

    const connect = async () => {
      await useInbox.getState().hydrate().catch(() => undefined);
      while (!cancelled) {
        if (!useInbox.getState().ownerKey) break;
        controller = new AbortController();
        try {
          for await (const event of streamInbox(useInbox.getState().cursor, controller.signal)) {
            if (cancelled) return;
            retry = 1000;
            useInbox.getState().applyEvent(event);
            if (event.event === "resync") {
              await useInbox.getState().hydrate().catch(() => undefined);
            }
            if (event.event === "error") {
              return;
            }
          }
        } catch (exc) {
          if ((exc as Error).name === "AbortError") return;
        }
        if (cancelled) return;
        await sleep(retry);
        retry = Math.min(retry * 2, 30000);
        await useInbox.getState().hydrateUnread().catch(() => undefined);
      }
    };

    void connect();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [ownerKey, visible]);
}
