"""会话删除：清理轮次、快照、附件、产物与工作区，且校验归属。"""

from uuid import uuid4

from app.config import settings
from app.db import SessionLocal
from app.models import (
    Artifact,
    Attachment,
    ContextSnapshot,
    Conversation,
    ConversationSkill,
    ConversationSkillChange,
    Document,
    MemoryJob,
    MemoryUpdate,
    Message,
    Run,
    ToolCall,
    Trace,
)
from app.services.history import delete_conversation


def test_delete_conversation_removes_owned_data_and_files():
    owner = f"user:{uuid4()}"
    conv_id = str(uuid4())
    run_id = str(uuid4())
    att_id, art_id, doc_id = str(uuid4()), str(uuid4()), str(uuid4())
    att_file = settings.data_dir / "attachments" / att_id / "a.txt"
    art_file = settings.data_dir / "artifacts" / art_id / "b.txt"
    doc_file = settings.data_dir / "uploads" / f"{doc_id}.md"
    ws_file = settings.data_dir / "workspaces" / conv_id / "note.md"
    for path in (att_file, art_file, doc_file, ws_file):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("x", encoding="utf-8")

    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="待删除"))
        db.add(Run(id=run_id, owner_key=owner, conversation_id=conv_id, turn_no=1, status="done"))
        db.add(Message(id=str(uuid4()), run_id=run_id, role="user", content="hi", seq=1))
        db.add(ToolCall(id=str(uuid4()), run_id=run_id, tool_name="web_search"))
        db.add(Trace(id=str(uuid4()), run_id=run_id, kind="model", name="model"))
        db.add(ContextSnapshot(
            id=str(uuid4()), run_id=run_id, conversation_id=conv_id, owner_key=owner,
            turn_no=1, step_no=1, model="m", payload_json={"categories": []},
        ))
        db.add(ConversationSkill(conversation_id=conv_id, skill_id="s1", owner_key=owner))
        db.add(ConversationSkillChange(
            id=str(uuid4()), owner_key=owner, conversation_id=conv_id, skill_id="s1",
            action="add", name="s1", summary="x",
        ))
        db.add(MemoryUpdate(
            id=str(uuid4()), owner_key=owner, owner_kind="user", conversation_id=conv_id,
            run_id=run_id, action="add", summary="x",
        ))
        db.add(MemoryJob(
            id=str(uuid4()), owner_key=owner, owner_kind="user", run_id=run_id,
            conversation_id=conv_id,
        ))
        db.add(Attachment(
            id=att_id, owner_key=owner, conversation_id=conv_id, run_id=run_id,
            filename="a.txt", path=str(att_file), mime="text/plain",
        ))
        db.add(Artifact(
            id=art_id, owner_key=owner, conversation_id=conv_id, run_id=run_id,
            filename="b.txt", path=str(art_file),
        ))
        db.add(Document(
            id=doc_id, owner_key=owner, conversation_id=conv_id, kind="temp",
            filename="c.md", path=str(doc_file),
        ))
        db.commit()

    try:
        assert delete_conversation(f"user:{uuid4()}", conv_id) is False
        with SessionLocal() as db:
            assert db.get(Conversation, conv_id) is not None

        assert delete_conversation(owner, conv_id) is True
        with SessionLocal() as db:
            assert db.get(Conversation, conv_id) is None
            assert db.get(Run, run_id) is None
            assert db.get(Attachment, att_id) is None
            assert db.get(Artifact, art_id) is None
            assert db.get(Document, doc_id) is None
        for path in (att_file.parent, art_file.parent, doc_file, ws_file.parent):
            assert not path.exists()
    finally:
        if att_file.exists() or art_file.exists() or ws_file.exists():
            with SessionLocal() as db:
                db.query(Conversation).filter(Conversation.id == conv_id).delete()
                db.query(Run).filter(Run.conversation_id == conv_id).delete()
                db.query(Message).filter(Message.run_id == run_id).delete()
                db.commit()
