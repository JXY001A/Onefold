import { useEffect, useState } from "react";
import { fetchCumulativeContext, type ContextCategory } from "../lib/context";

/** 所选轮次及其之前所有轮次的内容汇总，保持旧详情直到新数据就绪。 */
export function useContextCumulative(runId: string | null) {
  const [categories, setCategories] = useState<ContextCategory[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!runId) {
      setCategories([]);
      setLoaded(false);
      setError(null);
      return;
    }
    let alive = true;
    setLoaded(false);
    setError(null);
    void fetchCumulativeContext(runId)
      .then((value) => {
        if (alive) setCategories(value.categories);
      })
      .catch((e) => {
        if (alive) setError((e as Error).message);
      })
      .finally(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [runId]);

  return { categories, loaded, error };
}
