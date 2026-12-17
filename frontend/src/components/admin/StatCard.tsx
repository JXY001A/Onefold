import type { ReactNode } from "react";

/** 后台汇总卡片：统一展示指标名、数值与补充说明。 */
export default function StatCard({
  label,
  value,
  suffix,
  hint,
}: {
  label: string;
  value: ReactNode;
  suffix?: string;
  hint?: string;
}) {
  return (
    <div className="rounded border border-light-outline-variant bg-light-surface p-gutter-md dark:border-dark-outline-variant dark:bg-dark-surface">
      <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">{label}</p>
      <p className="mt-1 font-headline text-headline-md tabular-nums text-light-on-surface dark:text-dark-on-surface">
        {value}
        {suffix && (
          <span className="ml-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {suffix}
          </span>
        )}
      </p>
      {hint && <p className="mt-0.5 font-label text-label-xs text-light-outline dark:text-dark-outline">{hint}</p>}
    </div>
  );
}
