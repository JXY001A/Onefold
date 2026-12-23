"""对比显式压缩策略上线前后的上下文缓存命中率。

在部署成功时间点切分前后两段，每段最多拉取 7 天的 ContextSnapshot 快照：
  - 上线前：部署时间往前回溯（默认 7 天）
  - 上线后：从部署成功时间开始，最多取 7 天

运行方式（生产容器内，复用 DATABASE_URL）：
  docker compose exec -T app python -m app.scripts.context_cache_compare \
      --since 2026-12-23T10:30:00+08:00

仅查看最近 7 天（不区分上线前后）：
  docker compose exec -T app python -m app.scripts.context_cache_compare --days 7
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable

from sqlalchemy import select

from ..db import SessionLocal
from ..models import ContextSnapshot

MAX_WINDOW_DAYS = 7


@dataclass(frozen=True)
class SnapshotStat:
    """计算缓存命中率所需的最小快照字段。"""

    created_at: datetime
    run_id: str
    conversation_id: str
    turn_no: int
    step_no: int
    tokens_in: int
    cache_hit_tokens: int | None
    cache_miss_tokens: int | None
    estimated: bool

    @property
    def cache_total(self) -> int:
        return int(self.cache_hit_tokens or 0) + int(self.cache_miss_tokens or 0)

    @property
    def has_cache_telemetry(self) -> bool:
        """排除未上报缓存字段（hit/miss 均为空或 0）与估算快照。"""
        return (
            self.tokens_in > 0
            and not self.estimated
            and self.cache_hit_tokens is not None
            and self.cache_miss_tokens is not None
            and self.cache_total > 0
        )

    @property
    def hit_rate(self) -> float:
        total = self.cache_total
        return int(self.cache_hit_tokens or 0) / total if total > 0 else 0.0


def parse_time(value: str, *, field_name: str) -> datetime:
    """解析 ISO 8601 时间；不带时区的输入按 UTC 处理。"""
    raw = (value or "").strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise ValueError(f"{field_name} 不是合法的 ISO 8601 时间：{value}") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def resolve_windows(
    *,
    now: datetime,
    since: datetime | None,
    until: datetime | None,
    days: int,
    include_baseline: bool = True,
) -> dict[str, tuple[datetime, datetime] | None]:
    """生成最多 7 天的统计窗口；部署前窗口与部署后窗口分别封顶 7 天。"""
    if days < 1 or days > MAX_WINDOW_DAYS:
        raise ValueError(f"days 必须在 1 到 {MAX_WINDOW_DAYS} 之间")
    end = (until or now).astimezone(timezone.utc)
    lookback = timedelta(days=days)

    if since is None:
        return {"before": None, "after": (max(end - lookback, end - timedelta(days=MAX_WINDOW_DAYS)), end)}

    since = since.astimezone(timezone.utc)
    if since > end:
        raise ValueError("--since 不能晚于 --until")

    before_start = max(since - lookback, since - timedelta(days=MAX_WINDOW_DAYS))
    before = (before_start, since) if include_baseline else None
    after = (since, min(end, since + timedelta(days=MAX_WINDOW_DAYS)))
    return {"before": before, "after": after}


def _percentile(values: list[float], ratio: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * ratio
    low = math.floor(position)
    high = math.ceil(position)
    if low == high:
        return ordered[low]
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def summarize(rows: Iterable[SnapshotStat]) -> dict:
    """按真实缓存上报（hit/miss 非零）的步骤汇总缓存命中率。"""
    all_rows = list(rows)
    eligible = [row for row in all_rows if row.has_cache_telemetry]

    hit_total = sum(int(row.cache_hit_tokens or 0) for row in eligible)
    miss_total = sum(int(row.cache_miss_tokens or 0) for row in eligible)
    tokens_in_total = sum(row.tokens_in for row in eligible)
    step_rates = [row.hit_rate for row in eligible]

    runs: dict[str, list[SnapshotStat]] = defaultdict(list)
    for row in eligible:
        runs[row.run_id].append(row)
    run_rates = []
    first_step_hit = 0
    first_step_total = 0
    for steps in runs.values():
        run_hit = sum(int(step.cache_hit_tokens or 0) for step in steps)
        run_cache_total = sum(step.cache_total for step in steps)
        if run_cache_total > 0:
            run_rates.append(run_hit / run_cache_total)
        first = min(steps, key=lambda step: step.step_no)
        first_step_hit += int(first.cache_hit_tokens or 0)
        first_step_total += first.cache_total

    by_day: dict[str, list[SnapshotStat]] = defaultdict(list)
    for row in eligible:
        by_day[row.created_at.astimezone(timezone.utc).date().isoformat()].append(row)
    daily = []
    for day in sorted(by_day):
        day_rows = by_day[day]
        day_hit = sum(int(row.cache_hit_tokens or 0) for row in day_rows)
        day_total = sum(row.cache_total for row in day_rows)
        daily.append(
            {
                "date": day,
                "steps": len(day_rows),
                "weighted_hit_rate": day_hit / day_total if day_total > 0 else 0.0,
                "tokens_in": sum(row.tokens_in for row in day_rows),
            }
        )

    token_values = [float(row.tokens_in) for row in eligible]
    return {
        "snapshots": len(all_rows),
        "steps_with_cache": len(eligible),
        "steps_without_cache_telemetry": len(all_rows) - len(eligible),
        "estimated_excluded": sum(1 for row in all_rows if row.estimated),
        "conversations": len({row.conversation_id for row in eligible}),
        "runs": len(runs),
        "cache_hit_tokens": hit_total,
        "cache_miss_tokens": miss_total,
        "cache_total_tokens": hit_total + miss_total,
        "tokens_in_total": tokens_in_total,
        "weighted_hit_rate": (hit_total / (hit_total + miss_total)) if (hit_total + miss_total) else None,
        "mean_step_hit_rate": statistics.fmean(step_rates) if step_rates else None,
        "p50_step_hit_rate": _percentile(step_rates, 0.5),
        "p95_step_hit_rate": _percentile(step_rates, 0.95),
        "mean_run_hit_rate": statistics.fmean(run_rates) if run_rates else None,
        "first_step_weighted_hit_rate": (
            first_step_hit / first_step_total if first_step_total else None
        ),
        "tokens_in_p50": _percentile(token_values, 0.5),
        "tokens_in_p95": _percentile(token_values, 0.95),
        "tokens_in_max": max(token_values) if token_values else None,
        "daily": daily,
    }


def fetch_snapshots(start: datetime, end: datetime) -> list[SnapshotStat]:
    """按时间范围读取快照；只取轻量列，避免 JSONB payload 进入内存。"""
    if start >= end:
        return []
    stmt = (
        select(
            ContextSnapshot.created_at,
            ContextSnapshot.run_id,
            ContextSnapshot.conversation_id,
            ContextSnapshot.turn_no,
            ContextSnapshot.step_no,
            ContextSnapshot.tokens_in,
            ContextSnapshot.cache_hit_tokens,
            ContextSnapshot.cache_miss_tokens,
            ContextSnapshot.estimated,
        )
        .where(
            ContextSnapshot.created_at >= start,
            ContextSnapshot.created_at < end,
            ContextSnapshot.tokens_in > 0,
        )
        .order_by(ContextSnapshot.created_at, ContextSnapshot.step_no)
    )
    with SessionLocal() as db:
        rows = db.execute(stmt).all()
    return [
        SnapshotStat(
            created_at=row.created_at,
            run_id=row.run_id,
            conversation_id=row.conversation_id,
            turn_no=int(row.turn_no or 0),
            step_no=int(row.step_no or 0),
            tokens_in=int(row.tokens_in or 0),
            cache_hit_tokens=row.cache_hit_tokens,
            cache_miss_tokens=row.cache_miss_tokens,
            estimated=bool(row.estimated),
        )
        for row in rows
    ]


def _fmt_rate(value: float | None) -> str:
    return "—" if value is None else f"{value * 100:.2f}%"


def _fmt_int(value: float | int | None) -> str:
    return "—" if value is None else f"{int(value):,}"


def _fmt_time(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def _fmt_window(window: tuple[datetime, datetime] | None) -> str:
    if window is None:
        return "未统计"
    return f"{_fmt_time(window[0])} ~ {_fmt_time(window[1])}"


def print_report(
    *,
    windows: dict[str, tuple[datetime, datetime] | None],
    before: dict | None,
    after: dict,
    now: datetime,
) -> None:
    print("上下文缓存命中率对比（显式压缩策略）")
    print(f"生成时间：{_fmt_time(now)}")
    print(f"上线前窗口：{_fmt_window(windows.get('before'))}")
    print(f"上线后窗口：{_fmt_window(windows.get('after'))}")
    print(
        "口径：仅统计真实上报 cache hit/miss 且非估算的步骤；"
        "加权命中率 = Σ cache_hit_tokens / Σ(cache_hit_tokens + cache_miss_tokens)"
    )

    if before is not None:
        lines = [
            ("快照步骤数", "snapshots", _fmt_int),
            ("有效缓存步骤数", "steps_with_cache", _fmt_int),
            ("会话数", "conversations", _fmt_int),
            ("轮次数", "runs", _fmt_int),
            ("输入 tokens 合计", "tokens_in_total", _fmt_int),
            ("缓存命中 tokens", "cache_hit_tokens", _fmt_int),
            ("加权缓存命中率", "weighted_hit_rate", _fmt_rate),
            ("步骤平均命中率", "mean_step_hit_rate", _fmt_rate),
            ("单步命中率 P50", "p50_step_hit_rate", _fmt_rate),
            ("单步命中率 P95", "p95_step_hit_rate", _fmt_rate),
            ("每轮首步加权命中率", "first_step_weighted_hit_rate", _fmt_rate),
            ("每轮平均命中率", "mean_run_hit_rate", _fmt_rate),
            ("输入 tokens P50", "tokens_in_p50", _fmt_int),
            ("输入 tokens P95", "tokens_in_p95", _fmt_int),
            ("输入 tokens 最大值", "tokens_in_max", _fmt_int),
        ]
        print()
        print(f"{'指标':<24}{'上线前':>16}{'上线后':>16}{'变化':>16}")
        for label, key, formatter in lines:
            before_value = before.get(key)
            after_value = after.get(key)
            delta = "—"
            if before_value is not None and after_value is not None:
                if key.endswith("hit_rate"):
                    delta = f"{(after_value - before_value) * 100:+.2f} pp"
                else:
                    delta = f"{int(after_value - before_value):+,}"
            print(
                f"{label:<24}{formatter(before_value):>16}"
                f"{formatter(after_value):>16}{delta:>16}"
            )
    else:
        print()
        print(f"{'指标':<24}{'近 7 天':>16}")
        for label, key, formatter in [
            ("快照步骤数", "snapshots", _fmt_int),
            ("有效缓存步骤数", "steps_with_cache", _fmt_int),
            ("会话数", "conversations", _fmt_int),
            ("轮次数", "runs", _fmt_int),
            ("输入 tokens 合计", "tokens_in_total", _fmt_int),
            ("缓存命中 tokens", "cache_hit_tokens", _fmt_int),
            ("加权缓存命中率", "weighted_hit_rate", _fmt_rate),
            ("步骤平均命中率", "mean_step_hit_rate", _fmt_rate),
            ("单步命中率 P50", "p50_step_hit_rate", _fmt_rate),
            ("单步命中率 P95", "p95_step_hit_rate", _fmt_rate),
            ("每轮首步加权命中率", "first_step_weighted_hit_rate", _fmt_rate),
            ("每轮平均命中率", "mean_run_hit_rate", _fmt_rate),
        ]:
            print(f"{label:<24}{formatter(after.get(key)):>16}")

    if after.get("daily"):
        print()
        print("上线后按日：")
        for item in after["daily"]:
            print(
                f"  {item['date']}  步骤 {item['steps']:>4}  "
                f"加权命中率 {_fmt_rate(item['weighted_hit_rate'])}  "
                f"输入 tokens {_fmt_int(item['tokens_in'])}"
            )


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="对比显式压缩策略上线前后的上下文缓存命中率")
    parser.add_argument(
        "--since",
        help="部署成功时间（ISO 8601，如 2026-12-23T10:30:00+08:00）；提供后切分上线前/上线后",
    )
    parser.add_argument("--until", help="统计截止时间（ISO 8601），默认当前时间")
    parser.add_argument(
        "--days",
        type=int,
        default=MAX_WINDOW_DAYS,
        help=f"每个统计窗口最多回溯天数，1~{MAX_WINDOW_DAYS}，默认 {MAX_WINDOW_DAYS}",
    )
    parser.add_argument(
        "--no-baseline",
        action="store_true",
        help="只在提供 --since 时统计上线后，不拉取上线前基线",
    )
    parser.add_argument("--json-out", help="把结果另存为 JSON 文件")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    now = datetime.now(timezone.utc)
    try:
        since = parse_time(args.since, field_name="--since") if args.since else None
        until = parse_time(args.until, field_name="--until") if args.until else None
        windows = resolve_windows(
            now=now,
            since=since,
            until=until,
            days=args.days,
            include_baseline=not args.no_baseline,
        )
    except ValueError as exc:
        parser.error(str(exc))

    before = None
    if windows.get("before") is not None:
        before_start, before_end = windows["before"]
        before = summarize(fetch_snapshots(before_start, before_end))
    after_start, after_end = windows["after"]
    after = summarize(fetch_snapshots(after_start, after_end))

    payload = {
        "generated_at": now.isoformat(),
        "windows": {
            "before": (
                {"start": windows["before"][0].isoformat(), "end": windows["before"][1].isoformat()}
                if windows.get("before")
                else None
            ),
            "after": {"start": after_start.isoformat(), "end": after_end.isoformat()},
        },
        "before": before,
        "after": after,
    }
    print_report(windows=windows, before=before, after=after, now=now)

    if args.json_out:
        out_path = Path(args.json_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"\nJSON 已写入：{out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
