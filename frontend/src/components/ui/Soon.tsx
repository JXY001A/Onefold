import * as Tooltip from "@radix-ui/react-tooltip";
import clsx from "clsx";
import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  /** 悬停/聚焦提示文案，默认「随后开放」 */
  tip?: string;
  className?: string;
  /** 提示气泡位置，默认上方 */
  place?: "top" | "bottom";
};

/**
 * 「随后开放」禁用包装（Radix Tooltip）：保留功能可见，屏蔽点击，
 * 悬停或键盘聚焦时给出提示。aria 与显示时机由无头层保证。
 */
export default function Soon({ children, tip = "随后开放", className, place = "top" }: Props) {
  return (
    <Tooltip.Provider delayDuration={0}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <span
            tabIndex={0}
            className={clsx(
              "relative inline-flex cursor-not-allowed rounded-sm outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary",
              className,
            )}
          >
            <span className="pointer-events-none inline-flex opacity-50 saturate-50">{children}</span>
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            side={place}
            align="center"
            sideOffset={6}
            className="z-50 whitespace-nowrap rounded-sm border border-light-outline-variant bg-light-surface-container-highest px-2 py-1 font-label text-label-sm text-light-on-surface shadow-lg data-[state=delayed-open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container-highest dark:text-dark-on-surface"
          >
            {tip}
            <Tooltip.Arrow className="fill-light-surface-container-highest dark:fill-dark-surface-container-highest" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
