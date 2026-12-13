import { useEffect, useState } from "react";
import { fetchCumulativeContext, type ContextCategory } from "../lib/context";

/** 所选轮次及其之前所有轮次的内容汇总，保持旧详情直到新数据就绪。 */
export function useContextCumulative(runId: string | null) {
  const [categories, setCategories] = useState<ContextCategory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!runId) {
      setCategories([]);
      setError(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    void fetchCumulativeContext(runId)
      .then((value) => {
        if (alive) setCategories(value.categories);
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
  }, [runId]);

  return { categories, loading, error };
}
