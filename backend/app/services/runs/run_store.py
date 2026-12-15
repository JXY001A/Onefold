"""轮次与消息落库：每轮 run 的生命周期，以及一轮消息的批量写入。

messages 表只有 run_id，所以「按会话查消息」要借道 runs，见 message_reader。
"""

import json
from uuid import uuid4

from sqlalchemy import func, select

from ...db import SessionLocal
from ...models import Conversation, Message, Run, now
from ...run_status import RunStatus


def save_transcript(
    run_id: str,
    messages: list[dict],
    citations: list[dict] | None = None,
) -> None:
    """把一轮的完整消息落库（含工具步骤），seq 从 1 递增。

    messages 用 OpenAI 形状；assistant 的 tool_calls 存 JSON，tool 行通过
    tool_call_id 与它配对 —— 这是下一轮能原样回放的前提。
    引用只挂在最后一条 assistant 上，作为不可变快照随消息保存。
    """
    db = SessionLocal()
    try:
        last_assistant = max(
            (
                index
                for index, item in enumerate(messages)
                if item.get("role") == "assistant" and not item.get("tool_calls")
            ),
            default=-1,
        )
        citations_json = json.dumps(citations, ensure_ascii=False) if citations else None
        for seq, m in enumerate(messages, 1):
            role = m.get("role")
            if role not in ("user", "assistant", "tool"):
                continue
            calls = m.get("tool_calls")
            db.add(
                Message(
                    id=str(uuid4()),
                    run_id=run_id,
                    role=role,
                    content=m.get("content") or "",
                    seq=seq,
                    tool_call_id=m.get("tool_call_id"),
                    tool_name=m.get("name"),
                    tool_calls_json=json.dumps(calls, ensure_ascii=False) if calls else None,
                    # citations 只挂最终回答：last_assistant 是「最后一条不带 tool_calls 的
                    # assistant」的下标，而 seq 从 1 开始（enumerate(messages, 1)），
                    # 因此 last_assistant + 1 正是它的 seq；无最终回答时条件恒不成立。
                    citations_json=citations_json if seq == last_assistant + 1 else None,
                    created_at=now(),
                )
            )
        db.commit()
    finally:
        db.close()


def run_owner_and_status(run_id: str) -> tuple[str | None, str] | None:
    """取消接口用：返回 (owner_key, status)；run 不存在返回 None。"""
    db = SessionLocal()
    try:
        row = db.execute(
            select(Run.owner_key, Run.status).where(Run.id == run_id)
        ).first()
        return (row[0], row[1]) if row else None
    finally:
        db.close()


def create_run(
    user_id: str | None,
    conversation_id: str | None,
    *,
    owner_key: str | None = None,
    task_hash: str | None = None,
    spec_preset: str | None = None,
    spec_json: str | None = None,
) -> tuple[str, int]:
    """开始一轮对话：先建 run 记录，后续消息都挂在这个 run 下。返回 (run_id, turn_no)。"""
    run_id = str(uuid4())
    turn_no = 1
    db = SessionLocal()
    try:
        # 老调用方没传 owner_key 时，从会话回退；新调用方应显式传入
        if owner_key is None and conversation_id:
            owner_key = db.scalar(
                select(Conversation.owner_key).where(Conversation.id == conversation_id)
            )
        # 会话内轮次号：UUID 不适合做范围查询，turn_no 才是稳定排序依据
        last_turn = (
            db.scalar(
                select(func.max(Run.turn_no)).where(
                    Run.conversation_id == conversation_id
                )
            )
            if conversation_id
            else 0
        )
        turn_no = int(last_turn or 0) + 1
        db.add(
            Run(
                id=run_id,
                user_id=user_id,
                owner_key=owner_key,
                conversation_id=conversation_id,
                turn_no=turn_no,
                status=RunStatus.RUNNING.value,
                started_at=now(),
                task_hash=task_hash,
                spec_preset=spec_preset,
                spec_json=spec_json,
            )
        )
        db.commit()
    finally:
        db.close()
    return run_id, turn_no


def finish_run(
    run_id: str,
    status: str = RunStatus.DONE.value,
    error: str | None = None,
    usage: dict | None = None,
    plan=None,
) -> None:
    """结束一轮对话：更新状态、结束时间、usage 与任务计划。"""
    db = SessionLocal()
    try:
        run = db.get(Run, run_id)
        if run:
            # 写库边界统一转 .value，避免 str 子类被序列化成成员名
            run.status = status.value if isinstance(status, RunStatus) else status
            run.ended_at = now()
            run.error = error
            if usage:
                run.tokens_in = int(usage.get("tokens_in") or 0)
                run.tokens_out = int(usage.get("tokens_out") or 0)
                cost = usage.get("cost")
                if cost is not None:
                    run.cost = float(cost)
                run.pricing_version = usage.get("pricing_version")
                run.usage_estimated = bool(usage.get("estimated"))
            if plan is not None and plan.items:
                run.plan_json = plan.to_json()
                run.plan_status = plan.status
            db.commit()
    finally:
        db.close()