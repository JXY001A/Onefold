import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChatMessage } from "../lib/chat";
import { findTurnIndex, groupTurns, type ChatTurn } from "../lib/chatTurns";

export type TurnJumpTarget = { turnNo?: number; runId?: string; nonce: number };

const INITIAL_VISIBLE_TURNS = 15;
const TURN_BATCH = 15;
const SCROLL_TOP_OFFSET = 16;

type Options = {
  messages: ChatMessage[];
  conversationId?: string | null;
  jumpTurn?: TurnJumpTarget | null;
};

/** 消息列表控制器：轮次分组、窗口化渲染、轮次跳转与当前锚点同步。 */
export function useMessageList({ messages, conversationId, jumpTurn }: Options) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const turnElsRef = useRef(new Map<string, HTMLDivElement>());
  const preserveRef = useRef<{ height: number; top: number } | null>(null);
  const pendingKeyRef = useRef<string | null>(null);
  const lastNonceRef = useRef<number | null>(null);
  const groups = useMemo(() => groupTurns(messages), [messages]);
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_TURNS);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [showJump, setShowJump] = useState(false);

  const startIndex = Math.max(0, groups.length - visibleCount);
  const visibleGroups = groups.slice(startIndex);
  const hiddenCount = startIndex;

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_TURNS);
    setActiveKey(null);
    preserveRef.current = null;
    pendingKeyRef.current = null;
  }, [conversationId]);

  const setTurnRef = useCallback((key: string, node: HTMLDivElement | null) => {
    if (node) turnElsRef.current.set(key, node);
    else turnElsRef.current.delete(key);
  }, []);

  const scrollToBottom = useCallback((smooth = false) => {
    const run = () => {
      const container = scrollRef.current;
      if (container && container.scrollHeight > container.clientHeight + 1) {
        container.scrollTo({ top: container.scrollHeight, behavior: smooth ? "smooth" : "auto" });
      } else {
        endRef.current?.scrollIntoView({ block: "end", behavior: smooth ? "smooth" : "auto" });
      }
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else window.setTimeout(run, 16);
  }, []);

  const scrollToTurnKey = useCallback((key: string, smooth = true) => {
    const target = turnElsRef.current.get(key);
    if (!target) return;
    stickRef.current = false;
    setShowJump(true);
    const run = () => {
      const container = scrollRef.current;
      if (container && container.scrollHeight > container.clientHeight + 1) {
        const top =
          container.scrollTop +
          target.getBoundingClientRect().top -
          container.getBoundingClientRect().top -
          SCROLL_TOP_OFFSET;
        container.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
      } else {
        target.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
      }
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else window.setTimeout(run, 16);
  }, []);

  const updateActive = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const top = container.getBoundingClientRect().top;
    let candidate: string | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const turn of groups) {
      const element = turnElsRef.current.get(turn.key);
      if (!element) continue;
      const rect = element.getBoundingClientRect();
      if (rect.bottom < top + 1) continue;
      const distance = Math.abs(rect.top - top);
      if (distance < best) {
        best = distance;
        candidate = turn.key;
      }
    }
    if (candidate) setActiveKey(candidate);
    else if (groups.length) setActiveKey(groups[groups.length - 1].key);
  }, [groups]);

  const nearBottom = useCallback(() => {
    const container = scrollRef.current;
    if (container && container.scrollHeight > container.clientHeight + 1) {
      return container.scrollHeight - container.scrollTop - container.clientHeight < 80;
    }
    return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 80;
  }, []);

  const onScroll = useCallback(() => {
    const near = nearBottom();
    stickRef.current = near;
    setShowJump((current) => (near ? false : current || true));
    updateActive();
  }, [nearBottom, updateActive]);

  const jumpToBottom = useCallback(() => {
    stickRef.current = true;
    setShowJump(false);
    scrollToBottom(true);
  }, [scrollToBottom]);

  const loadEarlier = useCallback(() => {
    const container = scrollRef.current;
    preserveRef.current = container
      ? { height: container.scrollHeight, top: container.scrollTop }
      : null;
    stickRef.current = false;
    setVisibleCount((count) => count + TURN_BATCH);
  }, []);

  const requestTurnScroll = useCallback(
    (target: { turnNo?: number; runId?: string }) => {
      const index = findTurnIndex(groups, target);
      if (index < 0) return;
      const firstVisible = Math.max(0, groups.length - visibleCount);
      if (index < firstVisible) {
        pendingKeyRef.current = groups[index].key;
        setVisibleCount(groups.length - index + 1);
        return;
      }
      scrollToTurnKey(groups[index].key);
    },
    [groups, scrollToTurnKey, visibleCount],
  );

  const selectTurn = useCallback(
    (turn: ChatTurn) => requestTurnScroll({ runId: turn.runId, turnNo: turn.turnNo ?? undefined }),
    [requestTurnScroll],
  );

  useEffect(() => {
    if (!jumpTurn || jumpTurn.nonce === lastNonceRef.current) return;
    lastNonceRef.current = jumpTurn.nonce;
    requestTurnScroll(jumpTurn);
  }, [jumpTurn, requestTurnScroll]);

  useLayoutEffect(() => {
    const pending = pendingKeyRef.current;
    if (pending) {
      pendingKeyRef.current = null;
      scrollToTurnKey(pending);
      return;
    }
    const preserved = preserveRef.current;
    if (!preserved) return;
    preserveRef.current = null;
    const container = scrollRef.current;
    if (container) container.scrollTop = preserved.top + (container.scrollHeight - preserved.height);
  }, [visibleCount, groups.length, scrollToTurnKey]);

  useEffect(() => {
    const id = requestAnimationFrame(() => updateActive());
    return () => cancelAnimationFrame(id);
  }, [groups.length, visibleCount, updateActive]);

  return {
    scrollRef,
    endRef,
    stickRef,
    groups,
    visibleGroups,
    hiddenCount,
    activeKey,
    showJump,
    scrollToBottom,
    jumpToBottom,
    loadEarlier,
    onScroll,
    selectTurn,
    setTurnRef,
    batchSize: TURN_BATCH,
  };
}
