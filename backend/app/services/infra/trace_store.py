"""Trace 落库：finalizer 调用；失败只记日志，不影响聊天结果。"""

import logging
from uuid import uuid4

from ...db import SessionLocal
from ...models import Trace
from ...agent.core.trace import TraceStep

logger = logging.getLogger(__name__)


def save_trace(run_id: str, steps: list[TraceStep] | None) -> None:
    if not steps:
        return
    db = SessionLocal()
    try:
        db.add_all(
            [
                Trace(
                    id=str(uuid4()),
                    run_id=run_id,
                    step=item.step,
                    kind=item.kind,
                    name=item.name,
                    started_at=item.started_at,
                    elapsed_ms=item.elapsed_ms,
                    tokens_in=item.tokens_in,
                    tokens_out=item.tokens_out,
                    cost=item.cost,
                    error=item.error,
                    visibility=item.visibility,
                    meta_json=item.meta_json,
                )
                for item in steps
            ]
        )
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("save trace failed: run=%s", run_id)
    finally:
        db.close()
