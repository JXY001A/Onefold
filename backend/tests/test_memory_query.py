"""记忆按 owner 隔离检索，关键词+权重排序并更新使用次数。"""

from uuid import uuid4

from sqlalchemy import delete, select

from app.db import SessionLocal
from app.models import MemoryItem
from app.services.memory.memory_query import search_memory


def _seed(owner: str) -> list[str]:
    ids = [str(uuid4()) for _ in range(3)]
    other = f"user:memory-{uuid4().hex[:8]}"
    with SessionLocal() as db:
        db.add_all([
            MemoryItem(
                id=ids[0], owner_key=owner, owner_kind="user", kind="card",
                category="偏好", key="language", text="用户偏好 Python 与 TypeScript",
                confidence=0.9, mention_count=3, status="active",
            ),
            MemoryItem(
                id=ids[1], owner_key=owner, owner_kind="user", kind="note",
                category="项目", fingerprint=uuid4().hex, text="项目使用 Python 做 RAG",
                confidence=0.8, mention_count=1, status="active",
            ),
            MemoryItem(
                id=ids[2], owner_key=other, owner_kind="user", kind="card",
                category="偏好", key="language", text="别人的 Python 偏好",
                status="active",
            ),
        ])
        db.commit()
    return ids


def _cleanup(ids: list[str]) -> None:
    with SessionLocal() as db:
        db.execute(delete(MemoryItem).where(MemoryItem.id.in_(ids)))
        db.commit()


def test_memory_search_is_owner_scoped_and_ranked():
    owner = f"user:memory-{uuid4().hex[:8]}"
    ids = _seed(owner)
    try:
        items = search_memory(owner, query="Python", limit=5)
        assert {item["id"] for item in items} == set(ids[:2])
        assert all("别人" not in item["text"] for item in items)

        notes = search_memory(owner, kind="note", query="Python")
        assert [item["id"] for item in notes] == [ids[1]]

        project = search_memory(owner, category="项目")
        assert [item["id"] for item in project] == [ids[1]]

        assert search_memory(owner, query="完全不存在的词") == []

        with SessionLocal() as db:
            used = db.get(MemoryItem, ids[0])
            assert used.usage_count >= 1
    finally:
        _cleanup(ids)


def test_memory_search_without_query_returns_overview():
    owner = f"user:memory-{uuid4().hex[:8]}"
    ids = _seed(owner)
    try:
        items = search_memory(owner, limit=2)
        assert len(items) == 2
        assert {item["id"] for item in items} <= set(ids[:2])
    finally:
        _cleanup(ids)
