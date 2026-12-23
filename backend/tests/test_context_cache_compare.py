"""上下文缓存对比脚本的纯计算回归测试。"""

from datetime import datetime, timedelta, timezone

import pytest

from app.scripts.context_cache_compare import (
    SnapshotStat,
    parse_time,
    resolve_windows,
    summarize,
)


def _row(
    *,
    created_at: datetime,
    run_id: str,
    step_no: int,
    tokens_in: int,
    hit: int | None,
    miss: int | None,
    estimated: bool = False,
    conversation_id: str = "conv-1",
    turn_no: int = 1,
) -> SnapshotStat:
    return SnapshotStat(
        created_at=created_at,
        run_id=run_id,
        conversation_id=conversation_id,
        turn_no=turn_no,
        step_no=step_no,
        tokens_in=tokens_in,
        cache_hit_tokens=hit,
        cache_miss_tokens=miss,
        estimated=estimated,
    )


def test_parse_time_accepts_z_and_treats_naive_as_utc():
    assert parse_time("2026-12-23T10:00:00Z", field_name="--since") == datetime(
        2026, 12, 23, 10, 0, 0, tzinfo=timezone.utc
    )
    assert parse_time("2026-12-23T10:00:00", field_name="--since") == datetime(
        2026, 12, 23, 10, 0, 0, tzinfo=timezone.utc
    )
    with pytest.raises(ValueError):
        parse_time("not-a-time", field_name="--since")


def test_resolve_windows_caps_before_and_after_at_seven_days():
    now = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    since = datetime(2026, 12, 20, 8, 0, tzinfo=timezone.utc)

    windows = resolve_windows(now=now, since=since, until=None, days=7)

    assert windows["before"] == (since - timedelta(days=7), since)
    # 上线后从部署成功时间起算，即使已过去超过 7 天也只取前 7 天
    assert windows["after"] == (since, since + timedelta(days=7))

    no_baseline = resolve_windows(
        now=now, since=since, until=None, days=7, include_baseline=False
    )
    assert no_baseline["before"] is None
    assert no_baseline["after"] == (since, since + timedelta(days=7))


def test_resolve_windows_without_since_uses_single_recent_window():
    now = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    windows = resolve_windows(now=now, since=None, until=None, days=3)
    assert windows["before"] is None
    assert windows["after"] == (now - timedelta(days=3), now)


def test_resolve_windows_rejects_invalid_ranges():
    now = datetime(2026, 12, 30, 12, 0, tzinfo=timezone.utc)
    since = datetime(2026, 12, 30, 13, 0, tzinfo=timezone.utc)
    with pytest.raises(ValueError):
        resolve_windows(now=now, since=since, until=None, days=7)
    with pytest.raises(ValueError):
        resolve_windows(now=now, since=None, until=None, days=8)


def test_summarize_computes_weighted_and_first_step_hit_rates():
    base = datetime(2026, 12, 23, 10, 0, tzinfo=timezone.utc)
    rows = [
        _row(created_at=base, run_id="run-1", step_no=1, tokens_in=100, hit=0, miss=100),
        _row(
            created_at=base + timedelta(seconds=1),
            run_id="run-1",
            step_no=2,
            tokens_in=100,
            hit=80,
            miss=20,
        ),
        _row(
            created_at=base + timedelta(minutes=1),
            run_id="run-2",
            step_no=1,
            tokens_in=100,
            hit=50,
            miss=50,
            turn_no=2,
        ),
        # 未上报缓存字段：排除出命中率分母
        _row(
            created_at=base,
            run_id="run-3",
            step_no=1,
            tokens_in=100,
            hit=0,
            miss=0,
            conversation_id="conv-2",
        ),
        # 估算 usage：同样排除
        _row(
            created_at=base,
            run_id="run-4",
            step_no=1,
            tokens_in=100,
            hit=90,
            miss=10,
            estimated=True,
            conversation_id="conv-3",
        ),
    ]

    result = summarize(rows)

    assert result["snapshots"] == 5
    assert result["steps_with_cache"] == 3
    assert result["steps_without_cache_telemetry"] == 2
    assert result["conversations"] == 1
    assert result["runs"] == 2
    assert result["cache_hit_tokens"] == 130
    assert result["cache_miss_tokens"] == 170
    assert result["weighted_hit_rate"] == pytest.approx(130 / 300)
    # 每轮首步：(0 + 50) / (100 + 100)
    assert result["first_step_weighted_hit_rate"] == pytest.approx(0.25)
    # 每轮整体：run-1 = 80/200，run-2 = 50/100
    assert result["mean_run_hit_rate"] == pytest.approx((0.4 + 0.5) / 2)
    assert result["daily"][0]["steps"] == 3
    assert result["daily"][0]["weighted_hit_rate"] == pytest.approx(130 / 300)


def test_summarize_empty_rows():
    result = summarize([])
    assert result["snapshots"] == 0
    assert result["weighted_hit_rate"] is None
    assert result["daily"] == []
