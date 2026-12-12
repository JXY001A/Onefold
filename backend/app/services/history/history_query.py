"""按轮次/关键词读取当前会话的原始消息，供模型按需回查。"""

from sqlalchemy import select

from ...db import SessionLocal
from ...models import Conversation, ConversationSummary, Message, Run
from .history_replay import run_notes

MAX_TURNS = 5
MAX_QUERY_CHARS = 128
USER_CHARS = 1500
ASSISTANT_CHARS = 2500


def _owned(db, owner_key: str, conversation_id: str) -> Conversation | None:
    conv = db.get(Conversation, conversation_id)
    return conv if conv is not None and conv.owner_key == owner_key else None


def _clip(text: str, limit: int) -> str:
    value = (text or "").strip()
    return value if len(value) <= limit else value[:limit] + "…"


def _query_runs(
    db,
    conversation_id: str,
    query: str,
    limit: int,
    from_turn: int | None = None,
    to_turn: int | None = None,
) -> list[Run]:
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    filters = [
        Run.conversation_id == conversation_id,
        Message.role.in_(("user", "assistant")),
        Message.content.ilike(f"%{escaped}%", escape="\\"),
    ]
    if from_turn is not None:
        filters.append(Run.turn_no >= from_turn)
    if to_turn is not None:
        filters.append(Run.turn_no <= to_turn)
    rows = db.execute(
        select(Run.id)
        .join(Message, Message.run_id == Run.id)
        .where(*filters)
        .order_by(Run.turn_no.desc())
        .limit(limit * 4)
    )
    ids: list[str] = []
    for (run_id,) in rows:
        if run_id not in ids:
            ids.append(run_id)
        if len(ids) >= limit:
            break
    if not ids:
        return []
    found = {
        run.id: run
        for run in db.execute(select(Run).where(Run.id.in_(ids))).scalars()
    }
    return [found[run_id] for run_id in reversed(ids) if run_id in found]


def _range_runs(
    db, conversation_id: str, from_turn: int, to_turn: int, limit: int
) -> tuple[list[Run], bool]:
    runs = list(
        db.execute(
            select(Run)
            .where(
                Run.conversation_id == conversation_id,
                Run.turn_no >= from_turn,
                Run.turn_no <= to_turn,
            )
            .order_by(Run.turn_no.desc())
            .limit(limit)
        ).scalars()
    )
    return list(reversed(runs)), (to_turn - from_turn + 1) > limit


def _fallback_summary(db, owner_key: str, conversation_id: str, turn_no: int) -> str:
    value = db.scalar(
        select(ConversationSummary.summary)
        .where(
            ConversationSummary.conversation_id == conversation_id,
            ConversationSummary.owner_key == owner_key,
            ConversationSummary.status == "active",
            ConversationSummary.from_turn_no <= turn_no,
            ConversationSummary.to_turn_no >= turn_no,
        )
        .order_by(ConversationSummary.to_turn_no.desc())
        .limit(1)
    )
    return value or ""


def read_history(
    owner_key: str,
    conversation_id: str,
    *,
    query: str | None = None,
    from_turn: int | None = None,
    to_turn: int | None = None,
    limit: int = 3,
) -> tuple[list[dict], str]:
    """返回 (轮次列表, 提示语)；只读当前 owner 的指定会话。"""
    if not owner_key or not conversation_id:
        return [], "缺少会话上下文"
    limit = max(1, min(limit, MAX_TURNS))
    query = (query or "").strip()[:MAX_QUERY_CHARS]
    if not query and from_turn is None and to_turn is None:
        return [], "请提供关键词或轮次范围"

    db = SessionLocal()
    try:
        if _owned(db, owner_key, conversation_id) is None:
            return [], "会话不存在或无权访问"

        note = ""
        truncated = False
        if query:
            runs = _query_runs(
                db,
                conversation_id,
                query,
                limit,
                from_turn=from_turn,
                to_turn=to_turn,
            )
            if not runs:
                return [], "没有找到匹配的历史轮次"
            note = f"按关键词匹配到 {len(runs)} 轮"
        else:
            start = int(from_turn if from_turn is not None else to_turn)
            end = int(to_turn if to_turn is not None else from_turn)
            if start > end:
                start, end = end, start
            runs, truncated = _range_runs(db, conversation_id, start, end, limit)
            if not runs:
                return [], "没有找到对应轮次"
            note = f"读取第 {runs[0].turn_no}-{runs[-1].turn_no} 轮"
            if truncated:
                note += f"，范围过大仅返回最近 {limit} 轮"

        rows = list(
            db.execute(
                select(Message)
                .where(Message.run_id.in_([run.id for run in runs]))
                .order_by(Message.created_at, Message.seq)
            ).scalars()
        )
        grouped: dict[str, list[Message]] = {}
        for row in rows:
            grouped.setdefault(row.run_id, []).append(row)

        turns: list[dict] = []
        for run in runs:
            run_rows = grouped.get(run.id, [])
            user = "\n".join(
                row.content for row in run_rows if row.role == "user" and row.content
            )
            assistant = "\n".join(
                row.content
                for row in run_rows
                if row.role == "assistant" and row.content
            )
            tools = run_notes(run_rows, include_results=True)
            summary = ""
            if not user and not assistant and not tools:
                summary = _fallback_summary(
                    db, owner_key, conversation_id, run.turn_no
                )
            turns.append(
                {
                    "turn_no": run.turn_no,
                    "started_at": run.started_at.isoformat() if run.started_at else "",
                    "user": _clip(user, USER_CHARS),
                    "assistant": _clip(assistant, ASSISTANT_CHARS),
                    "tools": tools[:8],
                    "summary": _clip(summary, ASSISTANT_CHARS),
                }
            )
        return turns, note
    finally:
        db.close()
