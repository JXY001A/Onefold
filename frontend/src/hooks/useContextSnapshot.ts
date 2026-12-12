import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchLatestContext,
  fetchRunContext,
  type ContextLatest,
  type ContextRunDetail,
} from "../lib/context";

/** 会话面板上下文：本轮结束后按 activeId + refreshKey 重新拉取。 */
export function useContextSnapshot(conversationId: string | null, refreshKey: number) {
  const [latest, setLatest] = useState<ContextLatest | null>(null);
  const [runId, setRunId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ContextRunDetail | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retryRef = useRef<number | null>(null);

  const loadLatest = useCallback(async (attempt = 0) => {
    if (!conversationId) {
      setLatest(null);
      setRunId(null);
      setDetail(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const value = await fetchLatestContext(conversationId);
      setLatest(value);
      setRunId((prev) => {
        if (prev && value.runs.some((run) => run.run_id === prev)) return prev;
        return value.latest_run_id;
      });
      const first = value.runs[0];
      if (attempt < 2 && first && !first.has_snapshot) {
        if (retryRef.current !== null) window.clearTimeout(retryRef.current);
        retryRef.current = window.setTimeout(
          () => void loadLatest(attempt + 1),
          attempt === 0 ? 300 : 900,
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    setRunId(null);
    setDetail(null);
    setStep(null);
    void loadLatest();
    return () => {
      if (retryRef.current !== null) {
        window.clearTimeout(retryRef.current);
        retryRef.current = null;
      }
    };
  }, [loadLatest, refreshKey]);

  useEffect(() => {
    if (!runId) {
      setDetail(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    void fetchRunContext(runId, step ?? undefined)
      .then((value) => {
        if (alive) setDetail(value);
      })
      .catch((e) => {
        if (alive) setError((e as Error).message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [runId, step, refreshKey]);

  const selectRun = (id: string) => {
    setRunId(id);
    setStep(null);
  };

  return {
    latest,
    runId,
    detail,
    step,
    loading,
    error,
    selectRun,
    setStep,
    reload: () => void loadLatest(),
  };
}
