"""游客上传日限：第 3 篇被拒，且拒绝发生在写文件之前。"""

from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import KnowledgeBase
from app.services.documents.document_store import list_owned, remove_document


def _cleanup(owner: str) -> None:
    with SessionLocal() as db:
        for doc in list_owned(db, owner):
            remove_document(db, doc)
        db.execute(delete(KnowledgeBase).where(KnowledgeBase.owner_key == owner))
        db.commit()


def test_guest_document_daily_limit(monkeypatch):
    monkeypatch.setattr(settings, "guest_docs_per_day", 2)
    with TestClient(app) as client:
        assert client.post("/api/auth/guest").status_code == 200
        owner = f"guest:{client.cookies['guest_id']}"
        try:
            for index in range(2):
                res = client.post(
                    "/api/documents",
                    files={"file": (f"doc{index}.txt", b"hello", "text/plain")},
                )
                assert res.status_code == 200, res.text

            third = client.post(
                "/api/documents",
                files={"file": ("doc2.txt", b"hello", "text/plain")},
            )
            assert third.status_code == 403
            assert third.headers["X-Onefold-Code"] == "guest_doc_daily"
        finally:
            _cleanup(owner)
