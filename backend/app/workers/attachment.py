"""附件解析 worker：轮询 attachments 表，文档/图片解析并写回结果。"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path

from sqlalchemy.exc import SQLAlchemyError

from ..config import settings
from ..db import warn_db_unavailable
from ..services.attachments.analyzer import AttachmentParseError, parse_attachment_file
from ..services.attachments.store import (
    claim_attachment_job,
    fail_attachment_job,
    finish_attachment_job,
    requeue_stale_attachments,
)
from ..services.maintenance import run_periodic_cleanup
from .runner import run_worker_process

MAINTENANCE_INTERVAL_S = 3600

logger = logging.getLogger("onefold.attachment_worker")


def process_job(job: dict) -> None:
    attachment_id = str(job["id"])
    try:
        result = parse_attachment_file(
            Path(str(job["path"])),
            str(job.get("filename") or "file"),
            job.get("mime"),
        )
        finish_attachment_job(
            attachment_id,
            parse_source=result.get("parse_source"),
            extracted_text=result.get("extracted_text"),
            vision_summary=result.get("vision_summary"),
            meta_json=result.get("meta_json"),
        )
    except AttachmentParseError as exc:
        fail_attachment_job(attachment_id, str(exc), int(job.get("attempts") or 1), force=True)
    except Exception as exc:  # noqa: BLE001
        logger.exception("attachment job failed: %s", attachment_id)
        fail_attachment_job(
            attachment_id,
            f"{type(exc).__name__}: {exc}",
            int(job.get("attempts") or 1),
        )


def worker_loop(worker_id: str, stop_event: threading.Event) -> None:
    last_maintenance = 0.0
    while not stop_event.is_set():
        try:
            if time.monotonic() - last_maintenance > MAINTENANCE_INTERVAL_S:
                try:
                    run_periodic_cleanup()
                except Exception:  # noqa: BLE001 - 清理失败不影响附件解析
                    logger.exception("periodic cleanup failed")
                last_maintenance = time.monotonic()
            job = claim_attachment_job(worker_id)
            if job is None:
                stop_event.wait(settings.attachment_poll_s)
                continue
            process_job(job)
        except SQLAlchemyError as exc:
            warn_db_unavailable("attachment worker", exc)
            stop_event.wait(2.0)
        except Exception:  # noqa: BLE001
            logger.exception("attachment worker loop error")
            stop_event.wait(2.0)


def main() -> None:
    run_worker_process(
        name="attachment-worker",
        loop=worker_loop,
        concurrency=settings.attachment_worker_concurrency,
        requeue_stale=requeue_stale_attachments,
    )


if __name__ == "__main__":
    main()
