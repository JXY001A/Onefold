import { useEffect, useState } from "react";
import {
  fetchContextItem,
  type ContextItem,
  type ContextItemDetail,
} from "../lib/context";

/** 条目正文按需回源；切换轮次/步骤时清空当前选择。 */
export function useContextItem(runId: string | null, step: number | null) {
  const [activeItem, setActiveItem] = useState<ContextItem | null>(null);
  const [detail, setDetail] = useState<ContextItemDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setActiveItem(null);
    setDetail(null);
    setError(null);
  }, [runId, step]);

  const choose = async (item: ContextItem) => {
    if (activeItem?.id === item.id) {
      setActiveItem(null);
      setDetail(null);
      setError(null);
      return;
    }
    setActiveItem(item);
    setDetail(null);
    setError(null);
    const targetRun = item.detail_run_id ?? runId;
    const targetStep = item.detail_step ?? step;
    const targetId = item.detail_item_id ?? item.id;
    if (!targetRun || targetStep == null) return;
    setLoading(true);
    try {
      setDetail(await fetchContextItem(targetRun, targetStep, targetId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    setActiveItem(null);
    setDetail(null);
    setError(null);
  };

  return { activeItem, detail, loading, error, choose, reset };
}
