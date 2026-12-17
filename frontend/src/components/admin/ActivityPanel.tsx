import { useEffect, useMemo, useRef, useState } from "react";
import {
  fetchActivityDetails,
  fetchActivityTrend,
  formatDateTime,
  formatDuration,
  type ActivityDetailRow,
  type ActivityGranularity,
  type ActivityTrend,
} from "../../lib/admin";
import Button from "../ui/button";
import { EmptyText } from "../ui/kit";
import Pagination from "../ui/pagination";
import { TableShell, Td, Th, THead } from "../ui/table";
import StatCard from "./StatCard";

const GRANULARITIES: { value: ActivityGranularity; label: string }[] = [
  { value: "day", label: "按日" },
  { value: "week", label: "按周" },
  { value: "month", label: "按月" },
];

function deviceText(row: ActivityDetailRow): string {
  const parts = [row.device, row.os, row.browser].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function ActivityDetailTable({ rows }: { rows: ActivityDetailRow[] }) {
  return (
    <TableShell>
      <THead>
        <tr>
          <Th>用户</Th>
          <Th>活跃次数</Th>
          <Th>首次活跃</Th>
          <Th>最近活跃</Th>
          <Th>停留时长</Th>
          <Th>最近 IP / 归属地</Th>
          <Th>设备</Th>
        </tr>
      </THead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.user_id}>
            <Td>
              <div className="flex flex-col gap-0.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">{row.username}</span>
                <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">{row.email ?? row.user_id}</span>
              </div>
            </Td>
            <Td className="tabular-nums">{row.visits}</Td>
            <Td className="whitespace-nowrap text-light-on-surface-variant dark:text-dark-on-surface-variant">{formatDateTime(row.first_active_at)}</Td>
            <Td className="whitespace-nowrap text-light-on-surface-variant dark:text-dark-on-surface-variant">{formatDateTime(row.last_active_at)}</Td>
            <Td className="whitespace-nowrap tabular-nums">{formatDuration(row.duration_s)}</Td>
            <Td>
              {row.ip ? (
                <div className="flex flex-col gap-0.5">
                  <span className="font-mono text-mono-sm">{row.ip}</span>
                  <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">{row.location}</span>
                </div>
              ) : (
                "—"
              )}
            </Td>
            <Td className="whitespace-nowrap text-light-on-surface-variant dark:text-dark-on-surface-variant">{deviceText(row)}</Td>
          </tr>
        ))}
      </tbody>
    </TableShell>
  );
}

/** 活跃统计：按日/周/月趋势 + 点击柱形查看该时段登录用户明细。 */
export default function ActivityPanel() {
  const [granularity, setGranularity] = useState<ActivityGranularity>("day");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [trend, setTrend] = useState<ActivityTrend | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [details, setDetails] = useState<ActivityDetailRow[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const detailSeq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setTrend(null);
    setSelectedKey(null);
    setDetails([]);
    fetchActivityTrend(granularity)
      .then((data) => {
        if (cancelled) return;
        setTrend(data);
        const latestWithData = [...data.buckets].reverse().find((bucket) => bucket.visits > 0);
        setSelectedKey((latestWithData ?? data.buckets[data.buckets.length - 1])?.key ?? null);
      })
      .catch((exc) => {
        if (!cancelled) setError((exc as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [granularity, reloadNonce]);

  const buckets = trend?.buckets ?? [];
  const selectedBucket = useMemo(
    () => buckets.find((bucket) => bucket.key === selectedKey) ?? null,
    [buckets, selectedKey],
  );

  useEffect(() => {
    setPage(1);
    if (!selectedBucket) {
      setDetails([]);
      return;
    }
    const seq = ++detailSeq.current;
    setDetailLoading(true);
    setDetailError(null);
    fetchActivityDetails(selectedBucket.start, selectedBucket.end)
      .then((rows) => {
        if (seq === detailSeq.current) setDetails(rows);
      })
      .catch((exc) => {
        if (seq === detailSeq.current) setDetailError((exc as Error).message);
      })
      .finally(() => {
        if (seq === detailSeq.current) setDetailLoading(false);
      });
  }, [selectedBucket]);

  const maxUsers = Math.max(1, ...buckets.map((bucket) => bucket.active_users));
  const peak = useMemo(
    () => buckets.reduce((best, bucket) => (bucket.active_users > best.active_users ? bucket : best), buckets[0] ?? null),
    [buckets],
  );
  const labelStep = granularity === "day" ? 5 : granularity === "week" ? 2 : 1;
  const totalPages = Math.max(1, Math.ceil(details.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pagedDetails = details.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (loading) {
    return <div className="py-section text-center font-label text-label-sm text-light-outline dark:text-dark-outline">正在加载活跃统计…</div>;
  }
  if (error) {
    return (
      <div className="flex flex-col items-center gap-gutter-sm py-section text-center">
        <EmptyText>{error}</EmptyText>
        <Button variant="secondary" size="sm" onClick={() => setReloadNonce((value) => value + 1)}>重试</Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-gutter-md">
      {/* 顶部统计固定：粒度切换 + 汇总卡片；下方趋势与明细独立滚动 */}
      <div className="flex shrink-0 flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="inline-flex items-center gap-1">
            {GRANULARITIES.map((item) => (
              <Button
                key={item.value}
                variant={granularity === item.value ? "primary" : "secondary"}
                size="xs"
                aria-pressed={granularity === item.value}
                onClick={() => setGranularity(item.value)}
                className="!h-7 !rounded-sm !px-3 !text-label-sm"
              >
                {item.label}
              </Button>
            ))}
          </div>
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
            统计口径：已登录用户的页面访问记录
          </span>
        </div>

        <div className="grid gap-gutter-sm sm:grid-cols-3">
          <StatCard label="区间活跃用户" value={trend?.summary.active_users ?? 0} suffix="人" />
          <StatCard label="区间访问次数" value={trend?.summary.visits ?? 0} suffix="次" />
          <StatCard label="峰值单桶活跃" value={peak?.active_users ?? 0} suffix="人" hint={peak?.label} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        <div className="flex flex-col gap-gutter-md pb-1">
          <section className="rounded border border-light-outline-variant bg-light-surface p-gutter-md dark:border-dark-outline-variant dark:bg-dark-surface">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-gutter-sm">
              <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">活跃用户趋势</h3>
              <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">点击柱形查看该时段明细</span>
            </div>
            {buckets.length === 0 ? (
              <EmptyText>暂无活跃数据。</EmptyText>
            ) : (
              <div className="overflow-x-auto pb-1">
                <div className="flex items-end gap-1" style={{ minWidth: `${Math.max(560, buckets.length * 28)}px` }}>
                  {buckets.map((bucket, index) => {
                    const selected = bucket.key === selectedKey;
                    const height = bucket.active_users > 0 ? `${Math.max(4, Math.round((bucket.active_users / maxUsers) * 100))}%` : "2px";
                    const showLabel = index === 0 || index === buckets.length - 1 || index % labelStep === 0;
                    return (
                      <button
                        key={bucket.key}
                        type="button"
                        aria-pressed={selected}
                        title={`${bucket.key}：${bucket.active_users} 位活跃用户 / ${bucket.visits} 次访问`}
                        onClick={() => setSelectedKey(bucket.key)}
                        className="group flex min-w-[22px] flex-1 flex-col items-center gap-1 rounded-sm pt-2 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
                      >
                        <span className="flex h-36 w-full items-end justify-center">
                          <span
                            className={`w-full max-w-[26px] rounded-t transition-colors duration-state-change ${
                              selected
                                ? "bg-light-primary dark:bg-dark-primary"
                                : "bg-light-primary/35 group-hover:bg-light-primary/60 dark:bg-dark-primary/35 dark:group-hover:bg-dark-primary/60"
                            }`}
                            style={{ height }}
                          />
                        </span>
                        <span className={`h-4 font-mono text-label-xs tabular-nums ${selected ? "text-light-on-surface dark:text-dark-on-surface" : "text-light-outline dark:text-dark-outline"}`}>
                          {bucket.active_users > 0 ? bucket.active_users : ""}
                        </span>
                        <span className={`h-3 w-full truncate text-center font-label text-label-xs ${showLabel ? "text-light-outline dark:text-dark-outline" : "text-transparent"} ${selected ? "font-medium" : ""}`}>
                          {bucket.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                {selectedBucket ? `${selectedBucket.label} 活跃明细` : "活跃明细"}
              </h3>
              {selectedBucket && (
                <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                  {selectedBucket.active_users} 位用户 · {selectedBucket.visits} 次访问
                </span>
              )}
            </div>
            {detailError ? (
              <EmptyText>{detailError}</EmptyText>
            ) : detailLoading ? (
              <div className="py-gutter-md text-center font-label text-label-sm text-light-outline dark:text-dark-outline">加载明细…</div>
            ) : details.length === 0 ? (
              <div className="rounded border border-dashed border-light-outline-variant p-gutter-md dark:border-dark-outline-variant">
                <EmptyText className="text-center">该时段暂无活跃用户。</EmptyText>
              </div>
            ) : (
              <>
                <ActivityDetailTable rows={pagedDetails} />
                <Pagination
                  page={safePage}
                  pageSize={pageSize}
                  total={details.length}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  unit="位活跃用户"
                />
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
