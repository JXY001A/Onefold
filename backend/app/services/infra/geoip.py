"""IP 归属地解析：本机/内网 IP 本地判定，公网 IP 批量查询 ip-api 并落库缓存。"""

from __future__ import annotations

import ipaddress
from datetime import timedelta
from typing import Iterable

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ...models import IpGeoCache, as_utc, now

LOCAL_LOCATION = "本机/内网"
UNKNOWN_LOCATION = "未知"
CACHE_TTL = timedelta(days=30)
BATCH_SIZE = 100
API_URL = "http://ip-api.com/batch"
API_FIELDS = "status,message,country,regionName,city,query"


def normalize_ip(raw: str | None) -> str | None:
    """清理 IPv6 映射前缀并校验格式；非法值返回 None。"""
    if not raw:
        return None
    value = raw.strip()
    if value.startswith("::ffff:"):
        value = value[7:]
    if not value:
        return None
    try:
        ipaddress.ip_address(value)
    except ValueError:
        return None
    return value


def _is_local(value: str) -> bool:
    try:
        return not ipaddress.ip_address(value).is_global
    except ValueError:
        return True


def _fetch_locations(ips: list[str]) -> dict[str, str]:
    """调用 ip-api 批量接口；网络失败返回空字典，由调用方决定兜底。"""
    results: dict[str, str] = {}
    for start in range(0, len(ips), BATCH_SIZE):
        chunk = ips[start : start + BATCH_SIZE]
        try:
            with httpx.Client(timeout=4.0) as client:
                resp = client.post(
                    API_URL,
                    params={"fields": API_FIELDS, "lang": "zh-CN"},
                    json=chunk,
                )
                resp.raise_for_status()
                payload = resp.json()
        except Exception:  # noqa: BLE001 - 外部地理服务失败不影响后台页面
            continue
        if not isinstance(payload, list):
            continue
        for item in payload:
            if not isinstance(item, dict):
                continue
            ip = normalize_ip(str(item.get("query") or ""))
            if not ip:
                continue
            if item.get("status") != "success":
                results[ip] = UNKNOWN_LOCATION
                continue
            parts: list[str] = []
            for key in ("country", "regionName", "city"):
                part = str(item.get(key) or "").strip()
                if part and part not in parts:
                    parts.append(part)
            results[ip] = " · ".join(parts) or UNKNOWN_LOCATION
    return results


def resolve_locations(db: Session, ips: Iterable[str | None]) -> dict[str, str]:
    """批量解析 IP 归属地，返回 标准化 IP -> 地址文本；失败时返回「未知」或旧缓存。"""
    normalized = list({value for raw in ips if (value := normalize_ip(raw))})
    if not normalized:
        return {}
    locations: dict[str, str] = {}
    public: list[str] = []
    for ip in normalized:
        if _is_local(ip):
            locations[ip] = LOCAL_LOCATION
        else:
            public.append(ip)
    if not public:
        return locations

    rows = db.execute(select(IpGeoCache).where(IpGeoCache.ip.in_(public))).scalars().all()
    cache = {row.ip: row for row in rows}
    cutoff = now() - CACHE_TTL
    stale: list[str] = []
    for ip in public:
        row = cache.get(ip)
        if row is not None and row.location and as_utc(row.updated_at) >= cutoff:
            locations[ip] = row.location
        else:
            stale.append(ip)
    if not stale:
        return locations

    fetched = _fetch_locations(stale)
    timestamp = now()
    changed = False
    for ip in stale:
        location = fetched.get(ip)
        row = cache.get(ip)
        if location is None:
            # 外部接口失败：有旧缓存先兜底，不覆盖缓存时间
            locations[ip] = row.location if row is not None and row.location else UNKNOWN_LOCATION
            continue
        locations[ip] = location
        if row is None:
            db.add(IpGeoCache(ip=ip, location=location, updated_at=timestamp))
        elif row.location != location:
            row.location = location
            row.updated_at = timestamp
        elif as_utc(row.updated_at) < cutoff:
            row.updated_at = timestamp
        changed = True
    if changed:
        db.commit()
    return locations
