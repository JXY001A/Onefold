"""记忆提取 worker：任务队列抢单、模型返回结构兼容、schema 修复重试、证据校验后落库。"""

import threading
from datetime import timedelta
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from app.config import settings
from app.db import SessionLocal
from app.models import InboxMessage, MemoryJob, now
from app.services.memory import claim_memory_job, finish_memory_job, list_memory
from app.workers import document_index as index_worker
from app.workers import memory as worker
from app.workers import memory_extract
from tests.conftest import cleanup_owner


def test_claim_and_finish_job():
    owner = f"user:{uuid4()}"
    job_id = str(uuid4())
    try:
        with SessionLocal() as db:
            db.add(
                MemoryJob(
                    id=job_id,
                    owner_key=owner,
                    owner_kind="user",
                    run_id=job_id,
                    status="pending",
                    priority=0,
                    # 用过去时间，避免应用与数据库时钟有几毫秒偏差时本轮抢不到
                    run_after=now() - timedelta(seconds=1),
                    created_at=now(),
                )
            )
            db.commit()

        job = claim_memory_job("test-worker")
        assert job is not None
        assert job["id"] == job_id
        assert job["attempts"] == 1

        finish_memory_job(job_id, "empty", {"cards": 0, "notes": 0})
        with SessionLocal() as db:
            row = db.get(MemoryJob, job_id)
            assert row.status == "done"
            assert row.result == "empty"
    finally:
        cleanup_owner(owner)


def test_legacy_extraction_shape_is_normalized():
    # 复现线上 DeepSeek 返回的 id/type/content 形状
    result = worker.ExtractionResult.model_validate(
        {
            "cards": [
                {
                    "id": "user-name",
                    "type": "personal_info",
                    "content": "姓名：金显昱",
                    "source_message_id": "msg-1",
                }
            ],
            "notes": [
                {
                    "id": "onefold-platform",
                    "content": "用户在做 Onefold 平台。",
                    "source_message_id": "msg-2",
                }
            ],
        }
    )
    card = result.cards[0]
    # 未知类型（personal_info）不在 13 类中文枚举里，按设计降级为「其他」，不阻断提取
    assert (card.category, card.key, card.value) == (
        "其他",
        "user-name",
        "姓名：金显昱",
    )
    assert card.text == "姓名：金显昱"
    assert result.notes[0].text == "用户在做 Onefold 平台。"


def test_extract_repairs_invalid_schema_once(monkeypatch):
    # 第一次故意缺 source_message_id，第二次返回合法结构
    replies = iter(
        [
            '{"cards": [{"category": "profile", "key": "name", "value": "A", "text": "姓名：A"}], "notes": []}',
            '{"cards": [{"category": "profile", "key": "name", "value": "A", "text": "姓名：A", "source_message_id": "msg-1"}], "notes": []}',
        ]
    )
    calls = {"n": 0}

    def fake_call(*_args, **_kwargs):
        calls["n"] += 1
        return next(replies)

    monkeypatch.setattr(settings, "api_key", "test-key")
    # _call_model 定义在 memory_extract 里：patch 必须打在使用处，打门面无效
    monkeypatch.setattr(memory_extract, "_call_model", fake_call)
    result = worker._extract("user:test", [{"id": "msg-1", "role": "user", "content": "我叫 A"}], 0)
    assert calls["n"] == 2
    assert result.cards[0].source_message_id == "msg-1"


def test_worker_process_job_with_mocked_llm(monkeypatch):
    owner = f"user:{uuid4()}"
    try:
        # 不调真实 DeepSeek，只验证“证据校验 -> 落库”链路
        monkeypatch.setattr(
            worker,
            "run_turns",
            lambda *_args, **_kwargs: [
                {"id": "msg-1", "run_id": "run-x", "role": "user", "content": "以后回答先给结论"},
                {"id": "msg-2", "run_id": "run-x", "role": "assistant", "content": "好的"},
            ],
        )
        monkeypatch.setattr(
            worker,
            "_extract",
            lambda *_args, **_kwargs: worker.ExtractionResult(
                cards=[
                    worker.CardOp(
                        category="preference",
                        key="answer_style",
                        value="先给结论",
                        text="偏好：先给结论",
                        confidence=0.9,
                        source_message_id="msg-1",
                    )
                ],
                notes=[],
            ),
        )
        conversation_id = str(uuid4())
        worker.process_job(
            {
                "id": str(uuid4()),
                "owner_key": owner,
                "owner_kind": "user",
                "run_id": str(uuid4()),
                "conversation_id": conversation_id,
                "attempts": 1,
                "priority": 0,
            }
        )
        cards = list_memory(owner)["cards"]
        assert len(cards) == 1
        assert cards[0]["text"] == "偏好：先给结论"
        with SessionLocal() as db:
            inbox = db.scalars(select(InboxMessage).where(InboxMessage.owner_key == owner)).all()
            assert len(inbox) == 1
            assert inbox[0].type == "memory.extracted"
            assert inbox[0].payload["conversation_id"] == conversation_id
            assert inbox[0].payload["memory_ids"] == [cards[0]["id"]]
    finally:
        cleanup_owner(owner)

def test_memory_loop_survives_db_failure(monkeypatch):
    """领取任务时的数据库异常（如 pg AdminShutdown）不能让 worker 线程退出。
    2026-11-28 线上事故：claim 在 try 之外，DB 重启把两个线程打死，
    进程因心跳线程仍在而被误判健康，任务永久停摆。此测试锁定该行为。
    """
    calls = {"n": 0}
    stop = threading.Event()
    def flaky_claim(worker_id: str):
        calls["n"] += 1
        if calls["n"] == 1:
            raise OperationalError(
                "SELECT 1", {}, Exception("terminating connection due to administrator command")
            )
        stop.set()
        return None

    monkeypatch.setattr(worker, "claim_memory_job", flaky_claim)
    monkeypatch.setattr(worker, "RETRY_WAIT_S", 0.01, raising=False)
    thread = threading.Thread(target=worker.worker_loop, args=("test-loop", stop), daemon=True)
    thread.start()
    thread.join(timeout=3)

    assert not thread.is_alive(), "数据库异常后线程应继续运行而不是退出"
    assert calls["n"] >= 2, "第一次领取抛错后应退避重试，而不是结束循环"


def test_index_loop_survives_db_failure(monkeypatch):
    """索引 worker 的轮询循环同样必须容忍数据库异常。"""
    calls = {"n": 0}
    stop = threading.Event()
    def flaky_claim():
        calls["n"] += 1
        if calls["n"] == 1:
            raise OperationalError(
                "SELECT 1", {}, Exception("terminating connection due to administrator command")
            )
        stop.set()
        return None

    monkeypatch.setattr(index_worker, "cleanup_expired_documents", lambda: None)
    monkeypatch.setattr(index_worker, "claim_document_job", flaky_claim)
    monkeypatch.setattr(index_worker, "RETRY_WAIT_S", 0.01, raising=False)
    thread = threading.Thread(target=index_worker.worker_loop, args=("test-loop", stop), daemon=True)
    thread.start()
    thread.join(timeout=3)

    assert not thread.is_alive(), "数据库异常后线程应继续运行而不是退出"
    assert calls["n"] >= 2, "第一次领取抛错后应退避重试，而不是结束循环"


def test_extraction_prompt_only_contains_user_messages(monkeypatch):
    monkeypatch.setattr(
        memory_extract,
        "_existing_memories",
        lambda _owner: {
            "cards": [{"category": "身份", "key": "name", "value": "A", "text": "姓名：A"}],
            "notes": [{"category": "目标", "text": "用户正在转型为 Agent 工程师"}],
        },
    )
    messages = memory_extract._build_messages(
        "user:test",
        [
            {"id": "u1", "role": "user", "content": "我是一名前端工程师"},
            {"id": "a1", "role": "assistant", "content": "已用 resume-skill 生成 /workspace/jxy.html"},
            {"id": "u2", "role": "user", "content": "装 1"},
        ],
        0,
    )
    text = "\n".join(message["content"] for message in messages)
    assert "我是一名前端工程师" in text
    assert "resume-skill" not in text
    assert "/workspace/jxy.html" not in text
    assert "用户正在转型为 Agent 工程师" in text
    assert "助手和工具内容未提供" in text


def test_candidate_grounding_rejects_skill_and_artifact_tasks():
    from app.services.memory import candidate_supported_by_source

    assert not candidate_supported_by_source(
        "用户用 resume-skill 的模板生成求职简历（/workspace/jxy.html）",
        "从 0 做",
    )
    assert not candidate_supported_by_source(
        "已安装 i-have-adhd skill，希望后续回答按该格式输出",
        "上面已经有 地址了，你给我安装下。",
    )
    assert candidate_supported_by_source("技术栈：React、Ant Design", "技术栈主要是 react antd")
    assert candidate_supported_by_source(
        "用户会用 resume-skill 做简历",
        "我会用 resume-skill 做简历",
    )
    assert candidate_supported_by_source(
        "用户喜欢使用 i-have-adhd skill 的格式",
        "我喜欢 i-have-adhd 的格式",
    )


def test_worker_drops_assistant_process_memory_and_only_passes_user_turns(monkeypatch):
    owner = f"user:{uuid4()}"
    seen = {}
    try:
        monkeypatch.setattr(
            worker,
            "run_turns",
            lambda *_args, **_kwargs: [
                {"id": "u1", "run_id": "run-x", "role": "user", "content": "从 0 做"},
                {"id": "a1", "run_id": "run-x", "role": "assistant", "content": "已用 resume-skill 生成 /workspace/x.html"},
            ],
        )

        def fake_extract(_owner, turns, _priority):
            seen["turns"] = turns
            return worker.ExtractionResult(
                notes=[worker.NoteOp(
                    category="项目",
                    text="用户用 resume-skill 生成简历（/workspace/x.html），经历尚未补齐。",
                    confidence=0.9,
                    source_message_id="u1",
                )]
            )

        monkeypatch.setattr(worker, "_extract", fake_extract)
        job_id = str(uuid4())
        worker.process_job({
            "id": job_id,
            "owner_key": owner,
            "owner_kind": "user",
            "run_id": str(uuid4()),
            "conversation_id": str(uuid4()),
            "attempts": 1,
            "priority": 0,
        })
        assert [t["role"] for t in seen["turns"]] == ["user"]
        assert list_memory(owner)["notes"] == []
    finally:
        cleanup_owner(owner)
