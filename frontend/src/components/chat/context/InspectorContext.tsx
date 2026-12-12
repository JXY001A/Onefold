import { useEffect, useState } from "react";
import { useContextSnapshot } from "../../../hooks/useContextSnapshot";
import { useContextItem } from "../../../hooks/useContextItem";
import { timelinePoints, visibleCategories, type ContextMode } from "../../../lib/contextTimeline";
import { Card, EmptyText } from "../../ui/kit";
import ContextCategoryList from "./ContextCategoryList";
import ContextComposition from "./ContextComposition";
import ContextTimeline from "./ContextTimeline";
import ContextTiming from "./ContextTiming";
import ContextToolbar from "./ContextToolbar";
type Props = { conversationId: string | null; refreshKey: number };
/** 会话右侧上下文洞察：轮次/步骤、组成、分类与条目回源。 */
export default function InspectorContext({ conversationId, refreshKey }: Props) {
  const { latest, runId, detail, loading, error, selectRun } =
    useContextSnapshot(conversationId, refreshKey);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [mode, setMode] = useState<ContextMode>("total");
  const currentStep = detail?.step?.step ?? null;
  const categories = detail?.step?.payload.categories ?? [];
  const points = latest ? timelinePoints(latest.runs, mode) : [];
  const point = points.find((entry) => entry.run_id === runId);
  const barKeys = new Set((point?.displayCategories ?? []).map((entry) => entry.key));
  const browserCategories = visibleCategories(categories, barKeys, mode);
  const composition = detail?.steps.find((item) => item.step === currentStep) ?? null;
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
  if (error) return <EmptyText>{error}</EmptyText>;
  if (!latest) return <EmptyText>加载上下文…</EmptyText>;
  if (latest.runs.length === 0) return <EmptyText>还没有上下文快照；本轮结束后生成。</EmptyText>;

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex flex-col gap-gutter-md overflow-y-auto bg-light-background p-gutter-lg dark:bg-dark-background"
          : "flex flex-col gap-gutter-md"
      }
    >
      <ContextToolbar fullscreen={fullscreen} onToggle={() => setFullscreen((value) => !value)} />
      {loading && !detail && <EmptyText>加载上下文…</EmptyText>}
      {detail && !detail.step && (
        <EmptyText>这一轮没有上下文快照：旧 Run 或本轮仍在生成。</EmptyText>
      )}
      {detail?.step && (
        <div
          className="grid gap-gutter-md"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}
        >
          <div className="flex min-w-0 flex-col gap-gutter-md">
            {composition && (
              <Card className="p-gutter-sm">
                <ContextComposition step={composition} windowTokens={detail.window_tokens} />
              </Card>
            )}
            <Card className="p-gutter-sm">
              <ContextTiming timing={detail.timing} step={composition} />
            </Card>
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
            {browserCategories.length > 0 ? (
              <Card className="p-gutter-sm">
                <div className="mb-gutter-sm flex items-center justify-between gap-gutter-sm">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">上下文浏览器</span>
                  <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                    第 {detail.run.turn_no} 轮 · {mode === "total" ? "全量" : "增量"}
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
              </Card>
            ) : (
              <EmptyText>本轮没有新增上下文。</EmptyText>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
