import { useState } from "react";
import { FullscreenExitButton, usePanelFullscreen } from "../../ui/fullscreen";
import { useContextSnapshot } from "../../../hooks/useContextSnapshot";
import { useContextCumulative } from "../../../hooks/useContextCumulative";
import type { ContextStepSummary } from "../../../lib/context";
import { timelinePoints, visibleCategories, type ContextMode } from "../../../lib/contextTimeline";
import { Card, EmptyText } from "../../ui/kit";
import ContextBrowser from "./ContextBrowser";
import ContextComposition from "./ContextComposition";
import ContextEmptyState from "./ContextEmptyState";
import ContextSkeleton from "./ContextSkeleton";
import ContextTimeline from "./ContextTimeline";
import ContextTiming from "./ContextTiming";
import ContextToolbar from "./ContextToolbar";

type Props = {
  conversationId: string | null;
  refreshKey: number;
  /** 时间线点击轮次时滚动会话到对应轮次 */
  onJumpTurn?: (target: { runId?: string; turnNo?: number }) => void;
};

/** 会话右侧上下文洞察：概览 + 轮次时间线 + 上下文浏览器，三段单列堆叠。 */
export default function InspectorContext({ conversationId, refreshKey, onJumpTurn }: Props) {
  const { latest, runId, detail, error, selectRun } = useContextSnapshot(conversationId, refreshKey);
  const { fullscreen, toggle: toggleFullscreen, exit: exitFullscreen } = usePanelFullscreen();
  const [mode, setMode] = useState<ContextMode>("delta");
  const currentStep = detail?.step?.step ?? null;
  const categories = detail?.step?.payload.categories ?? [];
  const points = latest ? timelinePoints(latest.runs, mode) : [];
  const totalPoints = latest ? timelinePoints(latest.runs, "total") : [];
  const point = points.find((entry) => entry.run_id === runId);
  const cumulativePoint = totalPoints.find((entry) => entry.run_id === runId);
  const cumulative = useContextCumulative(runId);
  const composition = detail?.steps.find((item) => item.step === currentStep) ?? null;

  const overviewStep: ContextStepSummary | null = composition && cumulativePoint
    ? (() => {
        const total = cumulativePoint.displayCategories.reduce((sum, item) => sum + item.tokens, 0);
        return {
          ...composition,
          tokens_in: cumulativePoint.displayTokens,
          categories: cumulativePoint.displayCategories.map((item) => ({
            key: item.key,
            label: item.label,
            tokens: item.tokens,
            pct: total ? Number(((item.tokens / total) * 100).toFixed(1)) : 0,
            item_count: 0,
          })),
        };
      })()
    : composition;

  const barKeys = new Set((point?.displayCategories ?? []).map((entry) => entry.key));
  const selectedFull = visibleCategories(categories, barKeys, "total");
  const totalFallback = detail?.run.turn_no === 1 ? selectedFull : [];
  const totalCategories = cumulative.categories.length > 0
    ? cumulative.categories.filter((category) => barKeys.has(category.key))
    : totalFallback;
  const browserCategories = mode === "total"
    ? totalCategories
    : visibleCategories(categories, barKeys, mode, runId);
  const browserEmpty = mode === "delta"
    ? "本轮没有新增上下文。"
    : !cumulative.loaded
      ? "加载累计详情…"
      : cumulative.error ?? "本轮没有新增上下文。";

  const chooseRun = (id: string) => {
    selectRun(id);
    const target = latest?.runs.find((run) => run.run_id === id);
    if (target) onJumpTurn?.({ runId: target.run_id, turnNo: target.turn_no });
  };

  if (error && !detail) return <EmptyText>{error}</EmptyText>;
  const emptyState = !conversationId || (latest !== null && latest.runs.length === 0);

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-[60] overflow-y-auto bg-light-background p-gutter-lg dark:bg-dark-background"
          : "flex flex-col gap-gutter-md"
      }
    >
      {fullscreen && <FullscreenExitButton onExit={exitFullscreen} />}
      <div className={`mx-auto flex w-full flex-col gap-gutter-md ${fullscreen ? "max-w-[844px]" : ""}`}>
        {!fullscreen && <ContextToolbar fullscreen={false} onToggle={toggleFullscreen} />}
        {emptyState ? (
          <ContextEmptyState />
        ) : !latest || !detail?.step ? (
          <ContextSkeleton />
        ) : (
          <>
            <Card className="flex flex-col gap-gutter-md p-gutter-md">
              {overviewStep && <ContextComposition step={overviewStep} windowTokens={detail.window_tokens} />}
              <ContextTiming timing={detail.timing} step={composition} />
            </Card>
            <Card className="p-gutter-md">
              <ContextTimeline
                runs={latest.runs}
                currentRunId={runId}
                mode={mode}
                onMode={setMode}
                onRun={chooseRun}
              />
            </Card>
            <Card className="p-gutter-md">
              <ContextBrowser
                categories={browserCategories}
                mode={mode}
                turnNo={detail.run.turn_no}
                resetKey={`${runId ?? ""}:${mode}`}
                runId={runId}
                step={currentStep}
                emptyText={browserEmpty}
              />
            </Card>
          </>
        )}
      </div>
    </div>
  );
}
