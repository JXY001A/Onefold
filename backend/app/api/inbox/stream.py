"""通用消息盒子 SSE：DB 短轮询，不持有长 DB session。"""

import asyncio
import random
import time
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool

from app.config import settings
from app.services.inbox import events_after, unread_for_owner
from ..core.deps import resolve_principal_standalone
from ..core.sse import event_stream, sse_event

router = APIRouter()


@router.get("/stream")
async def stream_inbox(
    request: Request,
    after: int = Query(0, ge=0),
):
    principal = resolve_principal_standalone(request)
    owner_key = principal.owner_key
    cursor = max(0, after)

    async def gen():
        nonlocal cursor
        started = time.monotonic()
        last_auth = started
        last_ping = started
        idle_since = started
        yield sse_event(
            "ready",
            {"cursor": cursor, "unread": await run_in_threadpool(unread_for_owner, owner_key)},
        )
        while time.monotonic() - started < settings.inbox_stream_timeout_s:
            now = time.monotonic()
            if now - last_auth >= 300:
                try:
                    latest = await run_in_threadpool(resolve_principal_standalone, request)
                except HTTPException:
                    yield sse_event("error", {"code": "session_expired", "message": "登录已失效"})
                    break
                if latest.owner_key != owner_key:
                    yield sse_event("error", {"code": "identity_changed", "message": "身份已变化"})
                    break
                last_auth = now

            events = await run_in_threadpool(
                events_after, owner_key, cursor, settings.inbox_replay_limit
            )
            if len(events) >= settings.inbox_replay_limit:
                cursor = int(events[-1]["seq"])
                yield sse_event("resync", {"cursor": cursor})
                continue
            if events:
                for message in events:
                    seq = int(message["seq"])
                    cursor = seq
                    yield f"id: {seq}\n" + sse_event("inbox", {"seq": seq, "message": message})
                idle_since = time.monotonic()
            else:
                idle = time.monotonic() - idle_since > 60
                delay = settings.inbox_idle_poll_s if idle else settings.inbox_poll_s
                await asyncio.sleep(delay + random.uniform(0, 0.3))

            if time.monotonic() - last_ping >= 15:
                stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
                yield f": ping {stamp}\n\n"
                last_ping = time.monotonic()

    return event_stream(gen())
