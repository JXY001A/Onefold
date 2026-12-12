import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const MIN_WIDTH = 320;
const MAX_WIDTH = 900;

/** 右侧检查器宽度：展开按钮给默认 440，左边缘可拖拽到 320~900。 */
export function useInspectorWidth(expanded: boolean) {
  const [width, setWidth] = useState(expanded ? 440 : 320);
  const [dragging, setDragging] = useState(false);
  const start = useRef({ x: 0, width: 0 });

  useEffect(() => {
    setWidth(expanded ? 440 : 320);
  }, [expanded]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const next = start.current.width + (start.current.x - event.clientX);
    const limit = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 360));
    setWidth(Math.max(MIN_WIDTH, Math.min(limit, next)));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  return { width, dragging, onPointerDown, onPointerMove, onPointerUp };
}
