import { useEffect, useState } from "react";
import {
  searchKnowledge,
  type KnowledgeScope,
  type KnowledgeSearchResponse,
  type KnowledgeStatus,
} from "../lib/knowledge";

/** 知识库搜索：已发布页面走 RAG chunk 检索，未发布内容由后端做元数据兜底。 */
export function useKnowledgeSearch(
  query: string,
  status?: KnowledgeStatus | "",
  scope: KnowledgeScope = "personal",
) {
  const [data, setData] = useState<KnowledgeSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientMs, setClientMs] = useState<number | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setData(null);
      setLoading(false);
      setError(null);
      setClientMs(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setClientMs(null);
    const startedAt = performance.now();
    void searchKnowledge(text, { status, limit: 12, scope })
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setClientMs(Math.round(performance.now() - startedAt));
        }
      })
      .catch((exc: Error) => {
        if (!cancelled) {
          setError(exc.message);
          setData(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, status, scope, nonce]);

  return { data, loading, error, clientMs, retry: () => setNonce((value) => value + 1) };
}
