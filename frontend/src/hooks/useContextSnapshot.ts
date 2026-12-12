import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchLatestContext,
  fetchRunContext,
  type ContextLatest,
  type ContextRunDetail,
} from "../lib/context";

type SnapshotState = {
  latest: ContextLatest | null;
  runId: string | null;
  detail: ContextRunDetail | null;
  step: number | null;
};

const EMPTY: SnapshotState = { latest: null, runId: null, detail: null, step: null };

/** 会话面板上下文：新轮次就位后在后台原子替换，避免清空导致的闪烁。 */
export function useContextSnapshot(conversationId: string | null, refreshKey: number) {
  const [state, setState] = useState<SnapshotState>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stateRef = useRef<SnapshotState>(EMPTY);
  const conversationRef = useRef<string | null>(null);
  const requestRef = useRef(0);
  const retryRef = useRef<number | null>(null);

  const commit = useCallback((next: SnapshotState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const schedule = useCallback((run: () => void, delay: number) => {
    if (retryRef.current !== null) window.clearTimeout(retryRef.current);
    retryRef.current = window.setTimeout(() => {
      retryRef.current = null;
      run();
    }, delay);
  }, []);

  const load = useCallback(async (followLatest: boolean, attempt = 0) => {
    if (!conversationId) {
      commit(EMPTY);
      setLoading(false);
      setError(null);
      return;
    }
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const latest = await fetchLatestContext(conversationId);
      if (request !== requestRef.current) return;
      const current = stateRef.current;
      const keep = !followLatest && current.runId
        && latest.runs.some((run) => run.run_id === current.runId);
      const targetId = keep ? current.runId : latest.latest_run_id;
      if (!targetId) {
        commit({ latest, runId: null, detail: null, step: null });
        return;
      }
      const targetStep = targetId === current.runId ? current.step ?? undefined : undefined;
      const detail = await fetchRunContext(targetId, targetStep);
      if (request !== requestRef.current) return;
      const targetRun = latest.runs.find((run) => run.run_id === targetId);
      const waiting = !detail.step && !targetRun?.has_snapshot;
      if (waiting && targetId !== current.runId && current.detail && attempt < 2) {
        // 新一轮快照还没落库：先挂上新柱子，保留旧详情，稍后静默替换
        stateRef.current = { ...current, latest };
        setState(stateRef.current);
        schedule(() => void load(true, attempt + 1), attempt === 0 ? 300 : 900);
        return;
      }
      commit({ latest, runId: targetId, detail, step: targetStep ?? null });
      if (waiting && attempt < 2) {
        schedule(() => void load(followLatest, attempt + 1), attempt === 0 ? 300 : 900);
      }
    } catch (e) {
      if (request === requestRef.current && !stateRef.current.detail) {
        setError((e as Error).message);
      }
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [commit, conversationId, schedule]);

  useEffect(() => {
    const changed = conversationRef.current !== conversationId;
    conversationRef.current = conversationId;
    if (changed) {
      requestRef.current += 1;
      commit(EMPTY);
    }
    void load(true);
    return () => {
      if (retryRef.current !== null) {
        window.clearTimeout(retryRef.current);
        retryRef.current = null;
      }
    };
  }, [commit, conversationId, load, refreshKey]);

  const fetchDetail = useCallback(async (id: string, nextStep: number | null) => {
    const request = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const detail = await fetchRunContext(id, nextStep ?? undefined);
      if (request === requestRef.current) {
        commit({ ...stateRef.current, runId: id, detail, step: nextStep });
      }
    } catch (e) {
      if (request === requestRef.current) setError((e as Error).message);
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [commit]);

  const selectRun = useCallback((id: string) => {
    if (id === stateRef.current.runId) return;
    commit({ ...stateRef.current, runId: id, step: null });
    void fetchDetail(id, null);
  }, [commit, fetchDetail]);

  const setStep = useCallback((next: number | null) => {
    const id = stateRef.current.runId;
    if (!id) return;
    commit({ ...stateRef.current, step: next });
    void fetchDetail(id, next);
  }, [commit, fetchDetail]);

  return {
    latest: state.latest,
    runId: state.runId,
    detail: state.detail,
    step: state.step,
    loading,
    error,
    selectRun,
    setStep,
    reload: () => void load(false),
  };
}
