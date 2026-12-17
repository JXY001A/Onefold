"""管理后台：用户、用量、run 详情、存储。

权限分两层：admin/superadmin 读全部；superadmin 额外可改角色、停用账号
（超管角色本身只能手动改库）。越权统一 403，角色变更写 audit_logs 便于追溯。
"""

import os
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.capabilities import Capability, require_capability
from app.config import settings
from app.db import get_db
from app.models import AuditLog, Message, Run, ToolCall, UsageDaily, User, Visit, as_utc
from app.roles import Role
from app.services.infra.geoip import normalize_ip, resolve_locations
from ..core.deps import Principal, require_role

router = APIRouter()

SHANGHAI = ZoneInfo("Asia/Shanghai")
ACTIVITY_BUCKET_COUNTS = {"day": 30, "week": 12, "month": 12}

# 读接口走 capability，写角色/停用仍保留超管白名单
require_admin = require_capability(Capability.ADMIN_ACCESS)
require_superadmin = require_role(Role.SUPERADMIN)

def _audit(
    db: Session,
    principal: Principal,
    action: str,
    target: str,
    detail: dict,
    request: Request,
) -> None:
    """记录敏感操作（改角色、停用账号），与业务变更在同一个事务里提交。"""
    db.add(
        AuditLog(
            id=str(uuid4()),
            user_id=principal.id,
            action=action,
            target=target,
            detail_json=detail,
            ip=request.client.host if request.client else None,
        )
    )


# 获取用户列表（不含密码哈希）
@router.get("/users")
def list_users(
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = db.query(User).order_by(User.created_at.desc()).all()
    owner_keys = [f"user:{u.id}" for u in rows]
    last_active: dict[str, datetime] = {}
    if owner_keys:
        for owner_key, active_at in db.execute(
            select(Visit.owner_key, func.max(Visit.entered_at))
            .where(Visit.kind == "user", Visit.owner_key.in_(owner_keys))
            .group_by(Visit.owner_key)
        ).all():
            if active_at is not None:
                last_active[owner_key] = as_utc(active_at)
    locations = resolve_locations(db, [u.created_ip for u in rows])
    result = []
    for u in rows:
        norm_ip = normalize_ip(u.created_ip)
        active_at = last_active.get(f"user:{u.id}")
        result.append(
            {
                "id": u.id,
                "username": u.username,
                "email": u.email,
                "role": u.role,
                "status": u.status,
                "created_at": u.created_at.isoformat() if u.created_at else None,
                "created_ip": u.created_ip,
                "created_location": locations.get(norm_ip or "", "—") if u.created_ip else None,
                "last_active_at": active_at.isoformat() if active_at else None,
            }
        )
    return result


class RoleIn(BaseModel):
    role: Literal[Role.MEMBER, Role.ADMIN]


# 仅超管：指定/撤销管理员
@router.patch("/users/{user_id}/role")
def change_role(
    user_id: str,
    body: RoleIn,
    request: Request,
    principal: Principal = Depends(require_superadmin),
    db: Session = Depends(get_db),
):
    if user_id == principal.id:
        raise HTTPException(400, "不能修改自己的角色")
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "user not found")
    if user.role == Role.SUPERADMIN:
        raise HTTPException(400, "不能修改超管角色")
    before = user.role
    user.role = body.role
    _audit(db, principal, "role_change", user_id, {"from": before, "to": body.role}, request)
    db.commit()
    return {"ok": True, "id": user_id, "role": user.role}


class StatusIn(BaseModel):
    status: Literal["active", "disabled"]


# 仅超管：停用/启用账号
@router.patch("/users/{user_id}/status")
def change_status(
    user_id: str,
    body: StatusIn,
    request: Request,
    principal: Principal = Depends(require_superadmin),
    db: Session = Depends(get_db),
):
    if user_id == principal.id:
        raise HTTPException(400, "不能停用自己的账号")
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(404, "user not found")
    if user.role == Role.SUPERADMIN:
        raise HTTPException(400, "不能停用超管账号")
    before = user.status
    user.status = body.status
    _audit(db, principal, "status_change", user_id, {"from": before, "to": body.status}, request)
    db.commit()
    return {"ok": True, "id": user_id, "status": user.status}


# 获取用户用量
@router.get("/usage")
def usage(
    day: str | None = None,
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.query(UsageDaily)
    if day:
        q = q.filter(UsageDaily.day == day)
    rows = q.all()
    return [
        {
            "user_id": r.user_id,
            "day": r.day,
            "messages": r.messages,
            "tokens_in": r.tokens_in,
            "tokens_out": r.tokens_out,
            "tool_calls": r.tool_calls,
            "cost": r.cost,
        }
        for r in rows
    ]


# 获取 run 详情
@router.get("/runs/{run_id}")
def run_detail(
    run_id: str,
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    run = db.get(Run, run_id)
    if not run:
        raise HTTPException(404, "run not found")
    messages = db.query(Message).filter(Message.run_id == run_id).order_by(Message.created_at).all()
    tools = db.query(ToolCall).filter(ToolCall.run_id == run_id).order_by(ToolCall.created_at).all()
    return {
        "run": {
            "id": run.id,
            "status": run.status,
            "tokens_in": run.tokens_in,
            "tokens_out": run.tokens_out,
            "cost": run.cost,
            "error": run.error,
        },
        "messages": [{"role": m.role, "content": m.content} for m in messages],
        "tool_calls": [
            {
                "tool": t.tool_name,
                "args": t.args_json,
                "result": t.result_summary,
                "status": t.status,
                "elapsed_ms": t.elapsed_ms,
            }
            for t in tools
        ],
    }


# 获取存储使用情况
@router.get("/storage")
def storage(_admin: Principal = Depends(require_admin)):
    total = 0
    per_dir: dict[str, int] = {}
    for root, _dirs, files in os.walk(settings.data_dir):
        for name in files:
            path = os.path.join(root, name)
            try:
                size = os.path.getsize(path)
            except OSError:
                continue
            total += size
            rel = os.path.relpath(root, settings.data_dir).split(os.sep)[0]
            per_dir[rel] = per_dir.get(rel, 0) + size
    return {
        "total_mb": round(total / 1024 / 1024, 2),
        "dirs_mb": {k: round(v / 1024 / 1024, 2) for k, v in per_dir.items()},
    }


def _activity_buckets(granularity: str) -> list[dict]:
    """按上海时区生成连续的时间桶（旧 → 新），时间范围统一转 UTC 供数据库比较。"""
    moment = datetime.now(timezone.utc)
    local_today = as_utc(moment).astimezone(SHANGHAI).replace(hour=0, minute=0, second=0, microsecond=0)
    buckets: list[dict] = []
    if granularity == "day":
        for offset in range(ACTIVITY_BUCKET_COUNTS["day"] - 1, -1, -1):
            start_local = local_today - timedelta(days=offset)
            end_local = start_local + timedelta(days=1)
            buckets.append(
                {
                    "key": start_local.strftime("%Y-%m-%d"),
                    "label": start_local.strftime("%m-%d"),
                    "start": start_local.astimezone(timezone.utc),
                    "end": end_local.astimezone(timezone.utc),
                }
            )
    elif granularity == "week":
        monday_local = local_today - timedelta(days=local_today.weekday())
        for offset in range(ACTIVITY_BUCKET_COUNTS["week"] - 1, -1, -1):
            start_local = monday_local - timedelta(days=offset * 7)
            end_local = start_local + timedelta(days=7)
            buckets.append(
                {
                    "key": start_local.strftime("%Y-%m-%d"),
                    "label": start_local.strftime("%m-%d") + " 周",
                    "start": start_local.astimezone(timezone.utc),
                    "end": end_local.astimezone(timezone.utc),
                }
            )
    else:
        month_start = local_today.replace(day=1)
        for offset in range(ACTIVITY_BUCKET_COUNTS["month"] - 1, -1, -1):
            year = month_start.year
            month = month_start.month - offset
            while month <= 0:
                month += 12
                year -= 1
            start_local = month_start.replace(year=year, month=month, day=1)
            if month == 12:
                end_local = start_local.replace(year=year + 1, month=1, day=1)
            else:
                end_local = start_local.replace(year=year, month=month + 1, day=1)
            buckets.append(
                {
                    "key": start_local.strftime("%Y-%m"),
                    "label": f"{month}月",
                    "start": start_local.astimezone(timezone.utc),
                    "end": end_local.astimezone(timezone.utc),
                }
            )
    return buckets


# 登录用户活跃趋势（以 visits 为准）：按日/周/月分桶统计去重用户数与访问次数
@router.get("/active-users/trend")
def active_users_trend(
    granularity: str = "day",
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if granularity not in ACTIVITY_BUCKET_COUNTS:
        raise HTTPException(400, "granularity 只能是 day / week / month")
    buckets = _activity_buckets(granularity)
    range_start, range_end = buckets[0]["start"], buckets[-1]["end"]
    rows = db.execute(
        select(Visit.owner_key, Visit.entered_at).where(
            Visit.kind == "user",
            Visit.entered_at >= range_start,
            Visit.entered_at < range_end,
        )
    ).all()
    bucket_users = [set() for _ in buckets]
    bucket_visits = [0] * len(buckets)
    all_users: set[str] = set()
    total_visits = 0
    for owner_key, entered_at in rows:
        moment = as_utc(entered_at)
        all_users.add(owner_key)
        total_visits += 1
        for index, bucket in enumerate(buckets):
            if bucket["start"] <= moment < bucket["end"]:
                bucket_users[index].add(owner_key)
                bucket_visits[index] += 1
                break
    return {
        "granularity": granularity,
        "buckets": [
            {
                "key": bucket["key"],
                "label": bucket["label"],
                "start": bucket["start"].isoformat(),
                "end": bucket["end"].isoformat(),
                "active_users": len(bucket_users[index]),
                "visits": bucket_visits[index],
            }
            for index, bucket in enumerate(buckets)
        ],
        "summary": {"active_users": len(all_users), "visits": total_visits},
    }


def _parse_iso_datetime(value: str, field: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(400, f"{field} 时间格式错误") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


# 某个时间桶内的登录用户活跃明细（按用户聚合，保留最近一次访问的 IP/设备信息）
@router.get("/active-users/details")
def active_users_details(
    start: str,
    end: str,
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    start_at = _parse_iso_datetime(start, "start")
    end_at = _parse_iso_datetime(end, "end")
    if end_at <= start_at:
        raise HTTPException(400, "结束时间必须晚于开始时间")
    visits = db.execute(
        select(Visit)
        .where(
            Visit.kind == "user",
            Visit.entered_at >= start_at,
            Visit.entered_at < end_at,
        )
        .order_by(Visit.entered_at.desc())
    ).scalars().all()
    grouped: dict[str, dict] = {}
    for visit in visits:
        started = as_utc(visit.entered_at)
        last_active = as_utc(visit.last_active_at or visit.entered_at)
        duration = visit.duration_s
        if duration is None:
            duration = max(0, int((last_active - started).total_seconds()))
        entry = grouped.get(visit.owner_key)
        if entry is None:
            grouped[visit.owner_key] = {
                "first": started,
                "last": last_active,
                "visits": 1,
                "duration": duration,
                "ip": visit.ip,
                "device": visit.device,
                "os": visit.os,
                "browser": visit.browser,
                "entry_path": visit.entry_path,
            }
        else:
            entry["visits"] += 1
            entry["duration"] += duration
            if started < entry["first"]:
                entry["first"] = started
            if last_active > entry["last"]:
                entry["last"] = last_active
    if not grouped:
        return []
    user_ids = [key.removeprefix("user:") for key in grouped if key.startswith("user:")]
    users = (
        {f"user:{u.id}": u for u in db.execute(select(User).where(User.id.in_(user_ids))).scalars().all()}
        if user_ids
        else {}
    )
    locations = resolve_locations(db, [entry["ip"] for entry in grouped.values()])
    result = []
    for owner_key, entry in grouped.items():
        user = users.get(owner_key)
        norm_ip = normalize_ip(entry["ip"])
        result.append(
            {
                "user_id": user.id if user is not None else owner_key.removeprefix("user:"),
                "username": user.username if user is not None else "未知用户",
                "email": user.email if user is not None else None,
                "visits": entry["visits"],
                "first_active_at": entry["first"].isoformat(),
                "last_active_at": entry["last"].isoformat(),
                "duration_s": int(entry["duration"]),
                "ip": entry["ip"],
                "location": locations.get(norm_ip or "", "—") if entry["ip"] else "—",
                "device": entry["device"],
                "os": entry["os"],
                "browser": entry["browser"],
                "entry_path": entry["entry_path"],
            }
        )
    result.sort(key=lambda item: item["last_active_at"], reverse=True)
    return result[:200]


# 管理操作审计：角色变更、账号启停等敏感操作记录
@router.get("/audit-logs")
def audit_logs(
    limit: int = 200,
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    limit = max(1, min(limit, 500))
    rows = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit).all()
    user_ids = {row.user_id for row in rows if row.user_id} | {row.target for row in rows if row.target}
    users = {u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}
    locations = resolve_locations(db, [row.ip for row in rows])
    result = []
    for row in rows:
        actor = users.get(row.user_id or "")
        target_user = users.get(row.target or "")
        norm_ip = normalize_ip(row.ip)
        result.append(
            {
                "id": row.id,
                "created_at": row.created_at.isoformat() if row.created_at else None,
                "action": row.action,
                "actor_id": row.user_id,
                "actor_username": actor.username if actor else None,
                "actor_email": actor.email if actor else None,
                "target_id": row.target,
                "target_username": target_user.username if target_user else None,
                "detail": row.detail_json,
                "ip": row.ip,
                "ip_location": locations.get(norm_ip or "", "—") if row.ip else "—",
            }
        )
    return result