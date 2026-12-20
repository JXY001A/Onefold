import { useState } from "react";
import type { ContextStepSummary } from "../../../lib/context";
import { cachePercent, categoryColor, tokenLabel } from "../../../lib/contextInsight";
import Button from "../../ui/button";
import Icon from "../../ui/Icon";
import ContextWindowBar from "./ContextWindowBar";

type Props = {
  step: ContextStepSummary;
  windowTokens: number;
  compactRatio?: number;
  compactThreshold?: number;
};

/** 概览卡：窗口占比条（可放大看内部构成）、分类图例与缓存信息。 */
export default function ContextComposition({ step, windowTokens, compactRatio, compactThreshold }: Props) {
  const [zoomed, setZoomed] = useState(false);
  const categories = step.categories.filter((item) => item.tokens > 0);
  const categoryTotal = categories.reduce((sum, item) => sum + item.tokens, 0);
  const cache = cachePercent(step.cache_hit_tokens, step.cache_miss_tokens);
  const used = windowTokens > 0 ? step.tokens_in / windowTokens : null;
  const usedPct = used === null ? 0 : Math.min(100, used * 100);
  const usedLabel = used === null ? "未知" : `${(used * 100).toFixed(1)}%`;
  const remaining = Math.max(0, windowTokens - step.tokens_in);
  const windowLabel = windowTokens > 0 ? `${tokenLabel(windowTokens)} tokens` : "未配置";
  const usedTokens = tokenLabel(step.tokens_in);

  return (
    <section className="flex flex-col gap-gutter-md">
      <div className="flex flex-wrap items-baseline gap-gutter-sm">
        <span className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">
          当前上下文
        </span>
        <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
          窗口 {windowLabel}
        </span>
        <span className="ml-auto inline-flex items-baseline gap-1 rounded-full border border-light-outline-variant px-2.5 py-1 font-label text-label-sm text-light-on-surface-variant dark:border-dark-outline-variant dark:text-dark-on-surface-variant">
          已用
          <b className="font-semibold text-light-on-surface dark:text-dark-on-surface">
            {used === null ? "—" : `${usedPct.toFixed(1)}%`}
          </b>
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-gutter-sm">
        <span className="font-headline text-headline-lg tabular-nums text-light-on-surface dark:text-dark-on-surface">
          {usedTokens}
        </span>
        <span className="pb-0.5 font-label text-label-sm text-light-outline dark:text-dark-outline">
          / {windowLabel}
        </span>
      </div>
      <p className="-mt-gutter-sm font-label text-label-sm text-light-outline dark:text-dark-outline">
        当前窗口实际模型输入
        {compactRatio != null && compactThreshold != null && (
          <span>
            {" "}· 压缩阈值 {Math.round(compactRatio * 100)}%（{tokenLabel(compactThreshold)}）
          </span>
        )}
        {cache !== null && ` · 缓存命中 ${cache}%`}
        {` · ${step.estimated ? "估算" : "实际"}`}
      </p>

      <ContextWindowBar
        categories={categories}
        usedPct={usedPct}
        usedTokens={usedTokens}
        usedLabel={usedLabel}
        remaining={remaining}
        zoomed={zoomed}
        onToggle={() => setZoomed((value) => !value)}
      />

      <div className="flex flex-wrap items-center gap-gutter-sm">
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={zoomed}
          onClick={() => setZoomed((value) => !value)}
          className="bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-outline-variant dark:text-dark-on-surface-variant"
        >
          <Icon name={zoomed ? "fullscreen_exit" : "open_in_full"} size={13} />
          {zoomed ? "收起，回到占窗口比例" : "放大看内部构成"}
        </Button>
        <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
          {zoomed
            ? `放大后整条 = 已用 ${usedTokens}，彩色分段 = 各类别占比`
            : `整条 = ${windowLabel} 窗口，彩色段 = 已用的 ${usedLabel}（${usedTokens}）`}
        </span>
      </div>

      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-gutter-md gap-y-gutter-xs">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
            已用 {usedTokens} 的构成：
          </span>
          {categories.map((item) => {
            const pct = categoryTotal > 0 ? ((item.tokens / categoryTotal) * 100).toFixed(1) : "0.0";
            return (
              <span
                key={item.key}
                className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                title={`${item.label} ${tokenLabel(item.tokens)}`}
              >
                <span className={`h-2 w-2 rounded-sm ${categoryColor(item.key)}`} />
                {item.label} {pct}%
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}
