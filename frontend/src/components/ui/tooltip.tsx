import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";

type Props = {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  sideOffset?: number;
};

/** 通用悬停/聚焦提示：Radix Tooltip 无头层，统一外观与出现时机。 */
export default function Tooltip({
  content,
  children,
  side = "top",
  align = "center",
  sideOffset = 6,
}: Props) {
  return (
    <TooltipPrimitive.Provider delayDuration={100}>
      <TooltipPrimitive.Root>
        <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            align={align}
            sideOffset={sideOffset}
            className="z-50 whitespace-nowrap rounded-sm border border-light-outline-variant bg-light-surface-container-highest px-2 py-1 font-label text-label-sm text-light-on-surface shadow-lg data-[state=delayed-open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container-highest dark:text-dark-on-surface"
          >
            {content}
            <TooltipPrimitive.Arrow className="fill-light-surface-container-highest dark:fill-dark-surface-container-highest" />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </TooltipPrimitive.Root>
    </TooltipPrimitive.Provider>
  );
}
