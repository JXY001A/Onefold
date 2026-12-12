import type { ContextStepSummary } from "../../../lib/context";
import {
  CATEGORY_COLOR,
  CATEGORY_DOT,
  cachePercent,
  tokenLabel,
} from "../../../lib/contextInsight";
import { Badge } from "../../ui/kit";

type Props = { step: ContextStepSummary; windowTokens: number };

/** 当前步骤的 Prompt 组成：窗口占用、缓存与 3 列图例。 */
export default function ContextComposition({ step, windowTokens }: Props) {
  const categories = step.categories.filter((item) => item.tokens > 0);
  const cache = cachePercent(step.cache_hit_tokens, step.cache_miss_tokens);
  const used = windowTokens > 0 ? (step.tokens_in / windowTokens) * 100 : null;
  const usedPct = used === null ? 100 : Math.min(100, used);
  return (
    <section className="flex flex-col gap-gutter-sm">
      <div className="flex items-baseline justify-between gap-gutter-sm">
        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">当前上下文</span>
        <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
          窗口 {windowTokens > 0 ? tokenLabel(windowTokens) : "未配置"}
        </span>
      </div>
      <div className="flex items-end justify-between gap-gutter-sm">
        <div className="min-w-0">
          <div className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            {tokenLabel(step.tokens_in)}
            <span className="ml-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              / {windowTokens > 0 ? `${tokenLabel(windowTokens)} tokens` : "未知窗口"}
            </span>
          </div>
          <div className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            本轮上下文
            {cache !== null && ` · 缓存命中 ${cache}%`}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            {used === null ? "—" : `${used.toFixed(1)}%`}
          </div>
          <div className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">上下文已用</div>
        </div>
      </div>

      <div className="flex h-2 overflow-hidden rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high">
        <div className="flex h-full" style={{ width: `${usedPct}%` }}>
          {categories.map((item) => (
            <span
              key={item.key}
              className={CATEGORY_COLOR[item.key] ?? CATEGORY_COLOR.overhead}
              style={{ width: `${Math.max(0, item.pct)}%` }}
              title={`${item.label} ${tokenLabel(item.tokens)} · ${item.pct}%`}
            />
          ))}
        </div>
      </div>
      <div className="flex items-center justify-end">
        <Badge tone={step.estimated ? "warning" : "neutral"}>
          {step.estimated ? "估算" : "实际"}
        </Badge>
      </div>

      <div className="grid grid-cols-3 gap-x-gutter-sm gap-y-gutter-xs">
        {categories.map((item) => (
          <div key={item.key} className="flex min-w-0 items-center gap-1.5 font-label text-label-sm">
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${CATEGORY_DOT[item.key] ?? CATEGORY_DOT.overhead}`} />
            <span className="min-w-0 truncate text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {item.label}
            </span>
            <span className="shrink-0 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
              {tokenLabel(item.tokens)}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
