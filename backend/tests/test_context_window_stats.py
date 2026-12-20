"""上下文洞察：真实窗口统计与压缩生效轮次标注。"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import delete

from app.db import SessionLocal
from app.models import ContextSnapshot, Conversation, Run
from app.services.runs.context_store import recent_runs


def _payload(*, summary: bool) -> dict:
    history_items = [
        {
            "id": "history:1",
            "type": "user",
            "title": "用户消息",
            "tokens": 20,
            "preview": "问题",
            "precision": "ref",
            "source": {"type": "message", "message_id": None},
        }
    ]
    if summary:
        history_items.append(
            {
                "id": "history:2",
                "type": "conversation_summary",
                "title": "会话摘要",
                "tokens": 30,
                "preview": "[第 1-1 轮] 摘要",
                "precision": "preview",
                "source": {
                    "type": "message",
                    "message_id": None,
                    "summaries": [
                        {
                            "summary_id": "sum-1",
                            "from_turn_no": 1,
                            "to_turn_no": 1,
                            "summary_tokens": 30,
                            "source_tokens": 900,
                        }
                    ],
                },
            }
        )
    return {
        "version": 2,
        "step": 1,
        "categories": [
            {
                "key": "system",
                "label": "系统提示词",
                "tokens": 40,
                "pct": 40,
                "items": [
                    {
                        "id": "system:0",
                        "type": "system",
                        "title": "系统提示词",
                        "tokens": 40,
                        "preview": "系统提示词",
                        "precision": "exact",
                        "source": {"type": "system_prompt"},
                    }
                ],
            },
            {"key": "history", "label": "历史消息", "tokens": 50, "pct": 50, "items": history_items},
        ],
    }


def test_recent_runs_exposes_real_window_and_compression_point():
    owner = f"user:{uuid4().hex[:8]}"
    conv_id = str(uuid4())
    run_ids = [str(uuid4()), str(uuid4())]
    try:
        with SessionLocal() as db:
            db.add(Conversation(id=conv_id, owner_key=owner, title="窗口测试"))
            for idx, run_id in enumerate(run_ids, 1):
                db.add(
                    Run(
                        id=run_id,
                        owner_key=owner,
                        conversation_id=conv_id,
                        turn_no=idx,
                        status="done",
                    )
                )
                db.add(
                    ContextSnapshot(
                        id=str(uuid4()),
                        run_id=run_id,
                        conversation_id=conv_id,
                        owner_key=owner,
                        turn_no=idx,
                        step_no=1,
                        model="deepseek-flash",
                        tokens_in=150 + idx * 10,
                        tokens_out=10,
                        payload_version=2,
                        payload_json=_payload(summary=idx == 2),
                        size_bytes=500,
                    )
                )
            db.commit()

            runs = recent_runs(db, conv_id)
            latest, first = runs[0], runs[1]
            assert latest["window_tokens"] == 170
            assert latest["window_tokens"] != latest["delta_tokens"]
            keys = {item["key"]: item["tokens"] for item in latest["window_categories"]}
            assert keys["system"] == 40 and keys["conversation_summary"] == 30
            # 压缩首次在第二轮真实快照出现，作为压缩生效点返回
            assert first["compressions"] == []
            assert [item["summary_id"] for item in latest["compressions"]] == ["sum-1"]
            assert latest["compressions"][0]["from_turn_no"] == 1
    finally:
        with SessionLocal() as db:
            db.execute(delete(ContextSnapshot).where(ContextSnapshot.conversation_id == conv_id))
            db.execute(delete(Run).where(Run.conversation_id == conv_id))
            db.execute(delete(Conversation).where(Conversation.id == conv_id))
            db.commit()
