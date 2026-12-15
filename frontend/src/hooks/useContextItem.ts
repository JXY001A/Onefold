import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchContextItem,
  type ContextItem,
  type ContextItemDetail,
} from "../lib/context";

/** 上下文条目正文按需回源；按来源 run/step/item 缓存，分类展开或全屏时复用。 */
export function useContextItems(runId: string | null, step: number | null) {
  const cacheRef = useRef(new Map<string, ContextItemDetail>());
  const inflightRef = useRef(new Set<string>());
  const [details, setDetails] = useState<Record<string, ContextItemDetail>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const keyFor = useCallback(
    (item: ContextItem) => {
      const targetRun = item.detail_run_id ?? runId ?? "";
      const targetStep = item.detail_step ?? step ?? "";
      const targetId = item.detail_item_id ?? item.id;
      return `${targetRun}:${targetStep}:${targetId}`;
    },
    [runId, step],
  );

  useEffect(() => {
    cacheRef.current.clear();
    inflightRef.current.clear();
    setDetails({});
    setLoading({});
    setErrors({});
  }, [runId, step]);

  const load = useCallback(
    async (item: ContextItem) => {
      const key = keyFor(item);
      if (cacheRef.current.has(key) || inflightRef.current.has(key)) return;
      const targetRun = item.detail_run_id ?? runId;
      const targetStep = item.detail_step ?? step;
      const targetId = item.detail_item_id ?? item.id;
      if (!targetRun || targetStep == null) return;
      inflightRef.current.add(key);
      setLoading((prev) => ({ ...prev, [key]: true }));
      setErrors((prev) => ({ ...prev, [key]: "" }));
      try {
        const value = await fetchContextItem(targetRun, targetStep, targetId);
        cacheRef.current.set(key, value);
        setDetails((prev) => ({ ...prev, [key]: value }));
      } catch (error) {
        setErrors((prev) => ({
          ...prev,
          [key]: error instanceof Error ? error.message : "加载正文失败",
        }));
      } finally {
        inflightRef.current.delete(key);
        setLoading((prev) => ({ ...prev, [key]: false }));
      }
    },
    [keyFor, runId, step],
  );

  const detailOf = useCallback((item: ContextItem) => details[keyFor(item)] ?? null, [details, keyFor]);
  const isLoading = useCallback((item: ContextItem) => Boolean(loading[keyFor(item)]), [keyFor, loading]);
  const errorOf = useCallback((item: ContextItem) => errors[keyFor(item)] ?? null, [errors, keyFor]);

  return { detailOf, isLoading, errorOf, load };
}
