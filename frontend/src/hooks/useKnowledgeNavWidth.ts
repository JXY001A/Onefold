import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

export const KNOWLEDGE_NAV_MIN_WIDTH = 180;
export const KNOWLEDGE_NAV_MAX_WIDTH = 420;
export const KNOWLEDGE_NAV_DEFAULT_WIDTH = 240;
const STORAGE_KEY = "onefold.knowledge.navWidth";

function clampWidth(value: number): number {
  return Math.max(KNOWLEDGE_NAV_MIN_WIDTH, Math.min(KNOWLEDGE_NAV_MAX_WIDTH, Math.round(value)));
}

function readInitialWidth(): number {
  if (typeof window === "undefined") return KNOWLEDGE_NAV_DEFAULT_WIDTH;
  try {
    const raw = Number(window.localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(raw) && raw > 0) return clampWidth(raw);
  } catch {
    // localStorage 不可用时退回默认宽度
  }
  return KNOWLEDGE_NAV_DEFAULT_WIDTH;
}

/** 知识库分类目录宽度：拖拽调整并限制最小/最大，双击复位，方向键微调，宽度持久化。 */
export function useKnowledgeNavWidth() {
  const [width, setWidth] = useState(readInitialWidth);
  const [dragging, setDragging] = useState(false);
  const start = useRef({ x: 0, width: 0 });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(width));
    } catch {
      // 忽略持久化失败
    }
  }, [width]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width };
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setWidth(clampWidth(start.current.width + (event.clientX - start.current.x)));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
  };

  const resizeBy = useCallback((delta: number) => setWidth((current) => clampWidth(current + delta)), []);
  const reset = useCallback(() => setWidth(KNOWLEDGE_NAV_DEFAULT_WIDTH), []);

  return { width, dragging, onPointerDown, onPointerMove, onPointerUp, resizeBy, reset };
}
