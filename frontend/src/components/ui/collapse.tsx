import clsx from "clsx";
import type { ReactNode } from "react";

/** 展开/收起过渡：CSS grid 0fr↔1fr，内容保持挂载；关闭时不可聚焦。 */
export default function Collapse({
  open,
  children,
  className,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      aria-hidden={!open}
      inert={!open}
      className={clsx(
        "grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        className,
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
