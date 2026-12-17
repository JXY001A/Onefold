import { useEffect, useRef, useState } from "react";

/**
 * 最短加载态保持：loading 变为 true 后，至少持续 minMs 毫秒才返回 false。
 * 用于知识库切换/文档详情，避免接口很快时骨架屏一闪而过。
 */
export function useMinimumLoading(active: boolean, minMs = 1000): boolean {
  const [holding, setHolding] = useState(active);
  const startedAt = useRef<number | null>(active ? performance.now() : null);

  useEffect(() => {
    if (active) {
      startedAt.current = performance.now();
      setHolding(true);
      return;
    }
    if (startedAt.current === null) {
      setHolding(false);
      return;
    }
    const remain = minMs - (performance.now() - startedAt.current);
    if (remain <= 0) {
      startedAt.current = null;
      setHolding(false);
      return;
    }
    const timer = window.setTimeout(() => {
      startedAt.current = null;
      setHolding(false);
    }, remain);
    return () => window.clearTimeout(timer);
  }, [active, minMs]);

  return active || holding;
}
