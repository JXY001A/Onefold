import { useEffect, useRef, useState } from "react";
import { useContextSnapshot } from "../../../hooks/useContextSnapshot";
import { useContextItem } from "../../../hooks/useContextItem";
import { useContextCumulative } from "../../../hooks/useContextCumulative";
import { timelinePoints, visibleCategories, type ContextMode } from "../../../lib/contextTimeline";
import { Card, EmptyText } from "../../ui/kit";
import ContextCategoryList from "./ContextCategoryList";
import ContextComposition from "./ContextComposition";
import ContextSkeleton from "./ContextSkeleton";
import ContextTimeline from "./ContextTimeline";
import ContextTiming from "./ContextTiming";
import ContextToolbar from "./ContextToolbar";
type Props = { conversationId: string | null; refreshKey: number };
/** 会话右侧上下文洞察：轮次/步骤、组成、分类与条目回源。 */
export default function InspectorContext({ conversationId, refreshKey }: Props) {
  const { latest, runId, detail, error, selectRun } =
    useContextSnapshot(conversationId, refreshKey);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [mode, setMode] = useState<ContextMode>("total");
  const [wide, setWide] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const currentStep = detail?.step?.step ?? null;
  const categories = detail?.step?.payload.categories ?? [];
  const points = latest ? timelinePoints(latest.runs, mode) : [];
  const totalPoints = latest ? timelinePoints(latest.runs, "total") : [];
  const point = points.find((entry) => entry.run_id === runId);
  const cumulativePoint = totalPoints.find((entry) => entry.run_id === runId);
  const barKeys = new Set((point?.displayCategories ?? []).map((entry) => entry.key));
  const cumulative = useContextCumulative(runId);
  const selectedFull = visibleCategories(categories, barKeys, "total");
  const totalFallback = detail?.run.turn_no === 1 ? selectedFull : [];
  const totalCategories = cumulative.categories.length > 0
    ? cumulative.categories.filter((category) => barKeys.has(category.key))
    : totalFallback;
  const browserCategories = mode === "total"
    ? totalCategories
    : visibleCategories(categories, barKeys, mode, runId);
  const composition = detail?.steps.find((item) => item.step === currentStep) ?? null;
  const categoryTotal = cumulativePoint?.displayCategories.reduce((sum, item) => sum + item.tokens, 0) ?? 0;
  const compositionStep = composition && cumulativePoint
    ? {
        ...composition,
        tokens_in: cumulativePoint.displayTokens,
        categories: cumulativePoint.displayCategories.map((item) => ({
          ...item,
          label: item.key === "tool_results" ? "累计工具结果" : item.label,
          pct: categoryTotal ? Number(((item.tokens / categoryTotal) * 100).toFixed(1)) : 0,
          item_count: 0,
        })),
      }
    : composition;
  const deltaHasTools = (point?.displayCategories ?? []).some(
    (category) => category.key === "tool_results" && category.tokens > 0,
  );
  const item = useContextItem(runId, currentStep);
  useEffect(() => {
    setOpenKey(null);
    item.reset();
  }, [runId, currentStep]);
  useEffect(() => {
    const query = categories.find((category) => category.key === "current_query");
    if (!detail?.step || !query?.items.length) return;
    setOpenKey("current_query");
    void item.choose(query.items[0]);
  }, [detail?.step?.step]);
  useEffect(() => {
    const element = gridRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setWide(entry.contentRect.width >= 576);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [detail?.step?.step, fullscreen]);
  const chooseRun = (id: string) => { selectRun(id); setOpenKey(null); };
  const chooseCategory = (key: string) => {
    const next = openKey === key ? null : key;
    setOpenKey(next);
    const category = categories.find((entry) => entry.key === key);
    if (next && category?.items.length === 1 && item.activeItem?.id !== category.items[0].id) {
      void item.choose(category.items[0]);
    }
  };
  if (!conversationId) return <EmptyText>选择会话后查看上下文。</EmptyText>;
  if (error && !detail) return <EmptyText>{error}</EmptyText>;
  if (!latest) return <ContextSkeleton />;
  if (latest.runs.length === 0) return <ContextSkeleton />;

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex flex-col gap-gutter-md overflow-y-auto bg-light-background p-gutter-lg dark:bg-dark-background"
          : "flex flex-col gap-gutter-md"
      }
    >
      <ContextToolbar fullscreen={fullscreen} onToggle={() => setFullscreen((value) => !value)} />
      {!detail?.step && <ContextSkeleton />}
      {detail?.step && (
        <div
          ref={gridRef}
          className="grid gap-gutter-md"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}
        >
          <div className="flex min-w-0 flex-col gap-gutter-md">
            {compositionStep && (
              <Card className="p-gutter-sm">
                <ContextComposition step={compositionStep} windowTokens={detail.window_tokens} />
              </Card>
            )}
            {!wide && (
              <Card className="p-gutter-sm">
                <ContextTiming timing={detail.timing} step={composition} />
              </Card>
            )}
            <Card className="p-gutter-sm">
              <ContextTimeline
                runs={latest.runs}
                currentRunId={runId}
                mode={mode}
                onMode={setMode}
                onRun={chooseRun}
              />
            </Card>
          </div>
          <div className="flex min-w-0 flex-col gap-gutter-md">
            {wide && (
              <Card className="p-gutter-sm">
                <ContextTiming timing={detail.timing} step={composition} />
              </Card>
            )}
            {browserCategories.length > 0 ? (
              <Card className="p-gutter-sm">
                <div className="mb-gutter-sm flex items-center justify-between gap-gutter-sm">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">上下文浏览器</span>
                  <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                    第 {detail.run.turn_no} 轮 · {mode === "total" ? "累计汇总" : "增量"}
                  </span>
                </div>
                <ContextCategoryList
                  categories={browserCategories}
                  openKey={openKey}
                  activeItem={item.activeItem}
                  itemDetail={item.detail}
                  itemLoading={item.loading}
                  itemError={item.error}
                  onToggle={chooseCategory}
                  onItem={(entry) => void item.choose(entry)}
                />
                {mode === "delta" && !deltaHasTools && (
                  <p className="mt-gutter-sm font-label text-label-sm text-light-outline dark:text-dark-outline">
                    本轮未调用工具
                  </p>
                )}
              </Card>
            ) : mode === "total" && !cumulative.loaded ? (
              <EmptyText>加载累计详情…</EmptyText>
            ) : mode === "total" && cumulative.error ? (
              <EmptyText>{cumulative.error}</EmptyText>
            ) : (
              <EmptyText>本轮没有新增上下文。</EmptyText>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
