import type { ChatTurn } from "../../lib/chatTurns";

type Props = {
  turn: ChatTurn;
  label: string;
};

/** 轮次锚点摘要卡：去除 Markdown 噪音，仅保留轮次标识、问题与回答摘要。 */
export default function TurnTooltip({ turn, label }: Props) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none invisible absolute right-full top-1/2 z-30 mr-gutter-sm w-72 -translate-y-1/2 rounded-md border border-light-outline-variant bg-light-surface p-gutter-md text-left opacity-0 shadow-xl transition-opacity duration-state-change group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:border-dark-outline-variant dark:bg-dark-surface-container"
    >
      <span className="flex items-center justify-between gap-gutter-sm">
        <span className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">
          {label}
        </span>
        {turn.toolCount > 0 && (
          <span className="shrink-0 rounded-full bg-light-surface-container-high px-2 py-0.5 font-mono text-mono-sm text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
            {turn.toolCount} 次工具
          </span>
        )}
      </span>

      <span className="mt-gutter-sm flex flex-col gap-gutter-sm">
        <span className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">问题</span>
          <span className="line-clamp-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
            {turn.question || "（无用户消息）"}
          </span>
        </span>

        <span className="flex flex-col gap-1 border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">回答</span>
          {turn.answer ? (
            <span className="line-clamp-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {turn.answer}
            </span>
          ) : (
            <span className="font-body text-body-sm text-light-outline dark:text-dark-outline">
              暂无回答
            </span>
          )}
        </span>
      </span>
    </span>
  );
}
