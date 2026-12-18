import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { INSPECTOR_MAX_WIDTH, INSPECTOR_MIN_WIDTH } from "../../hooks/useInspectorWidth";
import Icon from "../ui/Icon";

type Props = {
  width: number;
  dragging: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onReset: () => void;
  onResizeBy: (delta: number) => void;
};

/** 检查器左边缘拖拽把手：常驻可见的抓手，支持拖拽、双击复位与方向键微调。 */
export default function InspectorResizeHandle({
  width,
  dragging,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onReset,
  onResizeBy,
}: Props) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      onResizeBy(24);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      onResizeBy(-24);
    } else if (event.key === "Home") {
      event.preventDefault();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="拖拽调整右侧面板宽度"
      aria-valuemin={INSPECTOR_MIN_WIDTH}
      aria-valuemax={INSPECTOR_MAX_WIDTH}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      title="拖拽调整宽度，双击恢复默认"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className="group absolute -left-2 top-0 z-30 hidden h-full w-4 cursor-col-resize touch-none items-center justify-center outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary lg:flex dark:focus-visible:outline-dark-primary"
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute left-1/2 top-0 z-0 h-full w-px -translate-x-1/2 rounded-full transition-all duration-150 ${
          dragging
            ? "bg-light-primary shadow-[0_0_10px_rgba(79,91,213,0.6)] dark:bg-dark-primary dark:shadow-[0_0_12px_rgba(102,143,255,0.6)]"
            : "bg-light-outline-variant/70 group-hover:bg-light-primary/80 group-hover:shadow-[0_0_8px_rgba(79,91,213,0.4)] dark:bg-dark-outline-variant/80 dark:group-hover:bg-dark-primary/80"
        }`}
      />
      <span
        aria-hidden="true"
        className={`relative z-10 flex h-11 w-4 items-center justify-center rounded-full border bg-light-surface shadow-sm transition-colors duration-state-change dark:bg-dark-surface ${
          dragging
            ? "border-light-primary text-light-primary dark:border-dark-primary dark:text-dark-primary"
            : "border-light-outline-variant text-light-outline group-hover:border-light-primary group-hover:text-light-primary dark:border-dark-outline-variant dark:text-dark-outline dark:group-hover:border-dark-primary dark:group-hover:text-dark-primary"
        }`}
      >
        <Icon name="drag_indicator" size={14} />
      </span>
    </div>
  );
}
