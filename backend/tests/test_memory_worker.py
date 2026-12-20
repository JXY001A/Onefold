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
                    "evidence_quote": "我叫金显昱",
                }
            ],
            "notes": [
                {
                    "id": "onefold-platform",
                    "content": "用户在做 Onefold 平台。",
                    "source_message_id": "msg-2",
                    "evidence_quote": "我在做 Onefold 平台",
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
            '{"cards": [{"category": "profile", "key": "name", "value": "A", "text": "姓名：A", "source_message_id": "msg-1", "evidence_quote": "我叫 A"}], "notes": []}',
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
                        evidence_quote="以后回答先给结论",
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
                "run_id": "run-x",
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


def test_platform_injected_and_skill_task_messages_are_filtered():
    from app.services.memory import (
        candidate_supported_by_source,
        is_extractable_user_message,
        is_platform_injected,
        is_skill_task_message,
    )

    injected = (
        "[系统生成上下文｜不是用户输入]\n"
        '<system_context kind="skill">[可用 Skill]\n[Skill: ui-ux-pro-max]</system_context>'
    )
    assert is_platform_injected(injected)
    assert not is_extractable_user_message(injected)
    assert not is_extractable_user_message("按这个这个吧 nextlevelbuilder/ui-ux-pro-max-skill")
    assert not is_extractable_user_message("帮我安装 i-have-adhd skill")
    assert is_skill_task_message("选用 ui-ux-pro-max skill")
    assert is_extractable_user_message("我平时习惯先列大纲再写代码")
    assert is_extractable_user_message("我会用 resume-skill 做简历")
    assert not candidate_supported_by_source(
        "选用 UI/UX 设计增强 skill：nextlevelbuilder/ui-ux-pro-max-skill",
        "按这个这个吧 nextlevelbuilder/ui-ux-pro-max-skill",
    )

    messages = memory_extract._build_messages(
        "user:test",
        [
            {"id": "u1", "role": "user", "content": injected},
            {"id": "u2", "role": "user", "content": "按这个这个吧 nextlevelbuilder/ui-ux-pro-max-skill"},
            {"id": "u3", "role": "user", "content": "我擅长 Python 后端开发"},
        ],
        0,
    )
    conversation = messages[-1]["content"]
    assert "nextlevelbuilder" not in conversation
    assert "[Skill: ui-ux-pro-max]" not in conversation
    assert "我擅长 Python 后端开发" in conversation


def test_auto_notes_require_explicit_memory_request(monkeypatch):
    owner = f"user:{uuid4()}"
    try:
        monkeypatch.setattr(
            worker,
            "run_turns",
            lambda *_a, **_k: [
                {"id": "u1", "run_id": "run-note", "role": "user", "content": "以后回答先给结论"},
            ],
        )
        monkeypatch.setattr(
            worker,
            "_extract",
            lambda *_a, **_k: worker.ExtractionResult(
                notes=[worker.NoteOp(
                    category="沟通",
                    text="用户希望回答先给结论",
                    source_message_id="u1",
                    evidence_quote="以后回答先给结论",
                )]
            ),
        )
        worker.process_job({
            "id": str(uuid4()),
            "owner_key": owner,
            "owner_kind": "user",
            "run_id": "run-note",
            "conversation_id": str(uuid4()),
            "attempts": 1,
            "priority": 0,
        })
        assert list_memory(owner)["notes"] == []

        worker.process_job({
            "id": str(uuid4()),
            "owner_key": owner,
            "owner_kind": "user",
            "run_id": "run-note",
            "conversation_id": str(uuid4()),
            "attempts": 1,
            "priority": 10,
        })
        assert len(list_memory(owner)["notes"]) == 1
    finally:
        cleanup_owner(owner)


def test_category_specific_grounding_rejects_task_answers():
    from app.services.memory import candidate_supported_by_source

    # 当前任务中的参数回答、需求澄清、任务计划不能作为长期记忆
    assert not candidate_supported_by_source(
        "项目组件库用 Radix UI（无样式，仅交互），样式自行定制",
        "1. 组件库使用的是 Radix UI ，没有样式，只有交互。样式自己按需定制",
        category="项目",
    )
    assert not candidate_supported_by_source(
        "用户希望助手在信息不足时直接提问确认，不要自行猜测",
        "帮我重新设计下上面的图片内容样式，需要什么信息可以问我，不需要瞎猜",
        category="沟通",
    )
    assert not candidate_supported_by_source(
        "用户想找 GitHub 上较好的简历生成 skill",
        "找一个专业设计页面的 skill 工具增强一下吧，去找找看",
        category="目标",
    )
    # 明确长期陈述仍可保留
    assert candidate_supported_by_source(
        "技术栈：React、Ant Design", "技术栈主要是 react antd", category="技能"
    )
    assert candidate_supported_by_source(
        "偏好：回答先给结论", "以后回答先给结论", category="沟通"
    )
    assert candidate_supported_by_source("姓名：张三", "我叫张三", category="身份")
    # 宠物属于长期关系事实，但仅限个人陈述，不把“写关于猫的文章”当作记忆
    assert candidate_supported_by_source(
        "用户家养了一只猫叫飞飞，是4岁的布偶公猫",
        "说错了我家猫叫飞飞，是一只 4 岁的布偶公猫。你记住它",
        category="关系",
    )
    assert not candidate_supported_by_source(
        "用户家养了一只猫叫飞飞",
        "帮我写一篇关于猫的文章",
        category="关系",
    )


def test_worker_only_extracts_current_run_user_message(monkeypatch):
    owner = f"user:{uuid4()}"
    seen: dict = {}
    try:
        monkeypatch.setattr(
            worker,
            "run_turns",
            lambda *_a, **_k: [
                {"id": "u-old", "run_id": "run-old", "role": "user", "content": "我叫张三"},
                {"id": "u-now", "run_id": "run-now", "role": "user", "content": "今天天气不错"},
            ],
        )

        def fake_extract(_owner, turns, _priority):
            seen["turns"] = turns
            return worker.ExtractionResult(
                cards=[worker.CardOp(
                    category="身份",
                    key="name",
                    value="张三",
                    text="姓名：张三",
                    source_message_id="u-old",
                    evidence_quote="我叫张三",
                )]
            )

        monkeypatch.setattr(worker, "_extract", fake_extract)
        worker.process_job({
            "id": str(uuid4()),
            "owner_key": owner,
            "owner_kind": "user",
            "run_id": "run-now",
            "conversation_id": str(uuid4()),
            "attempts": 1,
            "priority": 0,
        })
        assert [t["id"] for t in seen["turns"]] == ["u-now"]
        assert list_memory(owner)["cards"] == []
    finally:
        cleanup_owner(owner)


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
                    evidence_quote="从 0 做",
                )]
            )

        monkeypatch.setattr(worker, "_extract", fake_extract)
        job_id = str(uuid4())
        worker.process_job({
            "id": job_id,
            "owner_key": owner,
            "owner_kind": "user",
            "run_id": "run-x",
            "conversation_id": str(uuid4()),
            "attempts": 1,
            "priority": 0,
        })
        assert [t["role"] for t in seen["turns"]] == ["user"]
        assert list_memory(owner)["notes"] == []
    finally:
        cleanup_owner(owner)


def test_preference_and_habit_require_explicit_durable_source():
    from app.services.memory import preference_supported_by_source

    # 一次任务要求不能被推断成长期习惯/偏好
    assert not preference_supported_by_source("习惯", "先给我做个 demo 看下样式")
    assert not preference_supported_by_source("偏好", "这份简历用 readme 风格和时间轴，不要太花哨")
    assert preference_supported_by_source("偏好", "我以前提过，以后回答都先给结论")
    assert preference_supported_by_source("习惯", "我平时习惯先列大纲再写代码")
    assert preference_supported_by_source("身份", "随便说点东西")


def test_evidence_quote_must_be_verbatim_from_source():
    from app.services.memory import quote_supported_by_source

    assert quote_supported_by_source("我在阿里巴巴工作六年", "我在阿里巴巴工作六年，做前端。")
    assert quote_supported_by_source(" 我在阿里巴巴工作六年 ", "我在阿里巴巴工作六年。")
    assert not quote_supported_by_source("用户会用 resume-skill 生成简历", "从 0 做")
    assert not quote_supported_by_source("", "任意内容")
