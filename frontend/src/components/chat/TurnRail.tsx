import { useMemo } from "react";
import type { ChatTurn } from "../../lib/chatTurns";
import TurnTooltip from "./TurnTooltip";

type Props = {
  turns: ChatTurn[];
  activeKey: string | null;
  onSelect: (turn: ChatTurn) => void;
};

function densityClass(count: number): string {
  if (count <= 20) return "gap-1.5";
  if (count <= 40) return "gap-1";
  return "gap-0.5";
}

/** 会话右侧轮次锚点：hover/聚焦看轮次摘要，点击滚动到对应轮次。 */
export default function TurnRail({ turns, activeKey, onSelect }: Props) {
  const density = useMemo(() => densityClass(turns.length), [turns.length]);
  if (turns.length < 2) return null;
  return (
    <nav
      aria-label="轮次导航"
      className={`absolute right-3 top-1/2 z-10 hidden -translate-y-1/2 flex-col items-end lg:flex ${density}`}
    >
      {turns.map((turn, index) => {
        const active = turn.key === activeKey;
        const label = turn.turnNo != null ? `第 ${turn.turnNo} 轮` : `第 ${index + 1} 轮`;
        return (
          <button
            key={turn.key}
            type="button"
            aria-label={`跳转到${label}：${turn.question || turn.answer || "空消息"}`}
            aria-current={active ? "true" : undefined}
            onClick={() => onSelect(turn)}
            className="group relative flex items-center justify-end rounded-sm px-1 py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
          >
            <span
              className={`block h-0.5 rounded-full transition-all duration-state-change ${
                active
                  ? "w-4 bg-light-on-surface dark:bg-dark-on-surface"
                  : "w-2 bg-light-outline-variant group-hover:bg-light-primary dark:bg-dark-outline-variant dark:group-hover:bg-dark-primary"
              }`}
            />
            <TurnTooltip turn={turn} label={label} />
          </button>
        );
      })}
    </nav>
  );
}
