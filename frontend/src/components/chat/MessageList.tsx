import { useEffect, useRef } from "react";
import type { RunActivity as RunActivityState } from "../../lib/activity";
import type { ChatMessage } from "../../lib/chat";
import type { RunPlan } from "../../lib/planTypes";
import { useMessageList, type TurnJumpTarget } from "../../hooks/useMessageList";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import MessageEmptyState from "./MessageEmptyState";
import MessageSkeleton from "./MessageSkeleton";
import MessageItem from "./MessageItem";
import PlanStrip from "./PlanStrip";
import TurnRail from "./TurnRail";

type Props = {
  messages: ChatMessage[];
  loading?: boolean;
  plan?: RunPlan | null;
  status?: string;
  activity?: RunActivityState | null;
  error?: string | null;
  onPick?: (text: string) => void;
  suggestions?: string[];
  focus?: boolean;
  expanded?: boolean;
  running?: boolean;
  conversationId?: string | null;
  jumpTurn?: TurnJumpTarget | null;
};

/** 研究画布：轮次分组 + 窗口化渲染 + 右侧轮次锚点，仅在用户停留底部时自动跟随。 */
export default function MessageList({
  messages,
  loading = false,
  plan,
  status,
  activity,
  error,
  onPick,
  suggestions = [],
  focus = false,
  expanded = false,
  running = false,
  conversationId = null,
  jumpTurn = null,
}: Props) {
  const list = useMessageList({ messages, conversationId, jumpTurn });
  const prevMessagesRef = useRef<{ conversationId: string | null; length: number }>({
    conversationId,
    length: messages.length,
  });
  const lastAssistantIndex = messages.reduce(
    (index, message, current) => (message.role === "assistant" ? current : index),
    -1,
  );
  const lastMessageIndex = messages.length - 1;
  const width = expanded
    ? "max-w-[740px] gap-gutter-lg px-gutter-lg py-gutter-lg"
    : focus
      ? "max-w-[820px] gap-gutter-xl px-gutter-xl py-gutter-xl"
      : "max-w-[800px] gap-gutter-lg px-gutter-xl py-gutter-lg";
  const turnGap = focus ? "gap-gutter-xl" : "gap-gutter-lg";

  // 新用户消息发出时强制跳到最新位置，即使发送前停留在历史轮次锚点
  useEffect(() => {
    const previous = prevMessagesRef.current;
    prevMessagesRef.current = { conversationId, length: messages.length };
    if (previous.conversationId !== conversationId) return;
    if (messages.length <= previous.length) return;
    const appended = messages.slice(previous.length);
    if (appended.some((message) => message.role === "user")) {
      list.followLatest();
    }
  }, [messages, conversationId, list.followLatest]);

  useEffect(() => {
    if (!list.stickRef.current) return;
    const id = typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(() => list.scrollToBottom(false))
      : window.setTimeout(() => list.scrollToBottom(false), 33);
    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(id);
      else window.clearTimeout(id);
    };
  }, [messages, activity, status, error, list.scrollToBottom, list.stickRef]);

  if (loading) {
    return (
      <div className="relative lg:h-full">
        <div className="relative lg:h-full lg:overflow-y-auto">
          <MessageSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="relative lg:h-full">
      <div ref={list.scrollRef} onScroll={list.onScroll} className="relative lg:h-full lg:overflow-y-auto">
        <div className={`mx-auto flex w-full flex-col ${width}`}>
          <PlanStrip plan={plan ?? null} />
          {messages.length === 0 && <MessageEmptyState onPick={onPick} suggestions={suggestions} />}

          {list.hiddenCount > 0 && (
            <div className="flex justify-center">
              <Button variant="secondary" size="sm" onClick={list.loadEarlier}>
                加载更早的 {Math.min(list.batchSize, list.hiddenCount)} 轮
              </Button>
            </div>
          )}

          {list.visibleGroups.map((turn) => (
            <div
              key={turn.key}
              ref={(node) => list.setTurnRef(turn.key, node)}
              data-turn={turn.turnNo ?? undefined}
              className={`flex flex-col ${turnGap}`}
            >
              {turn.messages.map(({ message, index }) => (
                <MessageItem
                  key={index}
                  message={message}
                  focus={focus}
                  expanded={expanded}
                  showCaret={running && index === lastMessageIndex}
                  activity={index === lastAssistantIndex ? activity : null}
                  running={index === lastAssistantIndex && running}
                />
              ))}
            </div>
          ))}

          {status && (
            <p className="text-center font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {status}
            </p>
          )}
          {error && (
            <p className="text-center font-label text-label-sm text-light-error-strong dark:text-dark-error">{error}</p>
          )}

          {list.showJump && (
            <div className="pointer-events-none sticky bottom-gutter-sm z-10 mx-auto my-gutter-sm w-fit">
              <Button
                variant="secondary"
                size="xs"
                onClick={list.jumpToBottom}
                className="pointer-events-auto gap-1 shadow-md"
              >
                回到底部
                <Icon name="arrow_downward" size={14} />
              </Button>
            </div>
          )}
          <div ref={list.endRef} />
        </div>
      </div>
      <TurnRail turns={list.groups} activeKey={list.activeKey} onSelect={list.selectTurn} />
    </div>
  );
}
