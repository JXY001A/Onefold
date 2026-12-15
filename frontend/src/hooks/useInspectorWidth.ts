import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

export const INSPECTOR_MIN_WIDTH = 320;
export const INSPECTOR_MAX_WIDTH = 900;
const MIN_WIDTH = INSPECTOR_MIN_WIDTH;
const MAX_WIDTH = INSPECTOR_MAX_WIDTH;
const MIN_CHAT_WIDTH = 360;
const STEP = 24;
const EXPANDED_MIN_WIDTH = 440;

function widthLimit(): number {
  if (typeof window === "undefined") return MAX_WIDTH;
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - MIN_CHAT_WIDTH));
}

function clampWidth(value: number): number {
  return Math.max(MIN_WIDTH, Math.min(widthLimit(), value));
}

/** 默认宽度取视口宽度的 1/4，并受最小 320 / 最大 900 与聊天区最小宽度约束。 */
function defaultWidth(expanded: boolean): number {
  const quarter = typeof window === "undefined" ? 360 : Math.round(window.innerWidth * 0.25);
  const base = expanded ? Math.max(EXPANDED_MIN_WIDTH, quarter) : quarter;
  return clampWidth(base);
}

/** 右侧检查器宽度：默认视口 1/4，左边缘把手可拖拽，支持双击复位与方向键微调。 */
export function useInspectorWidth(expanded: boolean) {
  const [width, setWidth] = useState(() => defaultWidth(expanded));
  const [dragging, setDragging] = useState(false);
  const start = useRef({ x: 0, width: 0 });
  const userResized = useRef(false);

  useEffect(() => {
    userResized.current = false;
    setWidth(defaultWidth(expanded));
  }, [expanded]);

  useEffect(() => {
    const onResize = () => {
      setWidth((current) => {
        if (!userResized.current) return defaultWidth(expanded);
        return clampWidth(current);
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [expanded]);

  const reset = useCallback(() => {
    userResized.current = false;
    setWidth(defaultWidth(expanded));
  }, [expanded]);

  const resizeBy = useCallback((delta: number) => {
    userResized.current = true;
    setWidth((current) => clampWidth(current + delta));
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    userResized.current = true;
    const next = start.current.width + (start.current.x - event.clientX);
    setWidth(clampWidth(next));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  return { width, dragging, onPointerDown, onPointerMove, onPointerUp, reset, resizeBy };
}
