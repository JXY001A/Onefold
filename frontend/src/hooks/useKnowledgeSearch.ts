import { useEffect, useState } from "react";
import { searchKnowledge, type KnowledgeSearchResponse, type KnowledgeStatus } from "../lib/knowledge";

/** 知识库搜索：已发布页面走 RAG chunk 检索，未发布内容由后端做元数据兜底。 */
export function useKnowledgeSearch(query: string, status?: KnowledgeStatus | "") {
  const [data, setData] = useState<KnowledgeSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void searchKnowledge(text, { status, limit: 12 })
      .then((result) => {
        if (!cancelled) setData(result);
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
  }, [query, status, nonce]);

  return { data, loading, error, retry: () => setNonce((value) => value + 1) };
}
