"""Lab 只读 API：Run 列表、详情、Trace 与同任务 Diff。"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.capabilities import Capability, has_capability, require_capability
from app.db import get_db
from app.roles import Role
from ..core.deps import Principal
from app.services.runs.lab_diff import build_diff
from app.services.runs.lab_runs import list_runs, owned_run, run_detail

router = APIRouter()
viewer = require_capability(Capability.LAB_VIEW_OWN)


def _view_all(principal: Principal) -> bool:
    return has_capability(principal, Capability.LAB_VIEW_ALL)


def _full(principal: Principal) -> bool:
    return principal.role in (Role.ADMIN, Role.SUPERADMIN)


@router.get("/runs")
def runs(
    task_hash: str | None = None,
    limit: int = Query(20, ge=1, le=50),
    principal: Principal = Depends(viewer),
    db: Session = Depends(get_db),
):
    return list_runs(
        db,
        owner_key=principal.owner_key,
        view_all=_view_all(principal),
        task_hash=task_hash,
        limit=limit,
    )


@router.get("/runs/diff")
def diff(
    left: str = Query(...),
    right: str = Query(...),
    principal: Principal = Depends(viewer),
    db: Session = Depends(get_db),
):
    left_run = owned_run(db, left, owner_key=principal.owner_key, view_all=_view_all(principal))
    right_run = owned_run(db, right, owner_key=principal.owner_key, view_all=_view_all(principal))
    if left_run is None or right_run is None:
        raise HTTPException(404, "run not found")
    if not left_run.task_hash or not right_run.task_hash:
        raise HTTPException(400, "该 Run 没有任务指纹，无法比较")
    if left_run.task_hash != right_run.task_hash:
        raise HTTPException(400, "任务不同，不能做单变量对比")
    return build_diff(db, left_run, right_run, full=_full(principal))


@router.get("/runs/{run_id}")
def detail(
    run_id: str,
    principal: Principal = Depends(viewer),
    db: Session = Depends(get_db),
):
    run = owned_run(db, run_id, owner_key=principal.owner_key, view_all=_view_all(principal))
    if run is None:
        raise HTTPException(404, "run not found")
    return run_detail(db, run, full=_full(principal))


@router.get("/runs/{run_id}/trace")
def trace(
    run_id: str,
    principal: Principal = Depends(viewer),
    db: Session = Depends(get_db),
):
    run = owned_run(db, run_id, owner_key=principal.owner_key, view_all=_view_all(principal))
    if run is None:
        raise HTTPException(404, "run not found")
    return {"trace": run_detail(db, run, full=_full(principal))["trace"]}
