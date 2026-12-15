"""删除会话及其专属数据：消息、轮次、快照、附件、临时文档与工作区文件。"""

from __future__ import annotations

import shutil
from pathlib import Path

from sqlalchemy import delete, or_, select

from ...config import settings
from ...db import SessionLocal
from ...models import (
    Artifact,
    Attachment,
    Chunk,
    ContextSnapshot,
    Conversation,
    ConversationSkill,
    ConversationSkillChange,
    ConversationSummary,
    Document,
    DocumentJob,
    MemoryJob,
    MemoryUpdate,
    Message,
    Run,
    ToolCall,
    Trace,
)


def _remove_under(root: Path, target: Path | None, *, prune_parent: bool = False) -> None:
    """只删除 root 下的文件/目录，防止异常路径误删宿主文件。"""
    if target is None:
        return
    try:
        resolved_root = root.resolve()
        resolved = target.resolve()
        resolved.relative_to(resolved_root)
    except (OSError, ValueError):
        return
    if resolved.is_dir():
        shutil.rmtree(resolved, ignore_errors=True)
    else:
        resolved.unlink(missing_ok=True)
        if prune_parent and resolved != resolved_root:
            try:
                resolved.parent.rmdir()
            except OSError:
                pass


def delete_conversation(owner_key: str, conversation_id: str) -> bool:
    """删除属于 owner_key 的会话；存在运行中的轮次时拒绝删除。"""
    from ..runs.run_registry import has_active_run

    db = SessionLocal()
    try:
        conv = db.get(Conversation, conversation_id)
        if conv is None or conv.owner_key != owner_key:
            return False
        run_ids = list(
            db.execute(select(Run.id).where(Run.conversation_id == conversation_id)).scalars()
        )
        if any(has_active_run(rid) for rid in run_ids):
            raise RuntimeError("running")

        attachments = list(
            db.execute(
                select(Attachment).where(
                    or_(
                        Attachment.conversation_id == conversation_id,
                        Attachment.run_id.in_(run_ids) if run_ids else False,
                    )
                )
            ).scalars()
        )
        artifacts = list(
            db.execute(
                select(Artifact).where(
                    or_(
                        Artifact.conversation_id == conversation_id,
                        Artifact.run_id.in_(run_ids) if run_ids else False,
                    )
                )
            ).scalars()
        )
        temp_docs = list(
            db.execute(
                select(Document).where(
                    Document.conversation_id == conversation_id,
                    Document.kind == "temp",
                )
            ).scalars()
        )

        if temp_docs:
            doc_ids = [doc.id for doc in temp_docs]
            db.execute(delete(Chunk).where(Chunk.document_id.in_(doc_ids)))
            db.execute(delete(DocumentJob).where(DocumentJob.document_id.in_(doc_ids)))
            db.execute(delete(Document).where(Document.id.in_(doc_ids)))

        if run_ids:
            db.execute(delete(Message).where(Message.run_id.in_(run_ids)))
            db.execute(delete(ToolCall).where(ToolCall.run_id.in_(run_ids)))
            db.execute(delete(Trace).where(Trace.run_id.in_(run_ids)))
        db.execute(
            delete(ContextSnapshot).where(
                or_(
                    ContextSnapshot.conversation_id == conversation_id,
                    ContextSnapshot.run_id.in_(run_ids) if run_ids else False,
                )
            )
        )
        db.execute(delete(ConversationSummary).where(ConversationSummary.conversation_id == conversation_id))
        db.execute(delete(ConversationSkill).where(ConversationSkill.conversation_id == conversation_id))
        db.execute(
            delete(ConversationSkillChange).where(
                ConversationSkillChange.conversation_id == conversation_id
            )
        )
        db.execute(delete(MemoryUpdate).where(MemoryUpdate.conversation_id == conversation_id))
        db.execute(delete(MemoryJob).where(MemoryJob.conversation_id == conversation_id))
        db.execute(
            delete(Attachment).where(
                or_(
                    Attachment.conversation_id == conversation_id,
                    Attachment.run_id.in_(run_ids) if run_ids else False,
                )
            )
        )
        db.execute(
            delete(Artifact).where(
                or_(
                    Artifact.conversation_id == conversation_id,
                    Artifact.run_id.in_(run_ids) if run_ids else False,
                )
            )
        )
        db.execute(delete(Run).where(Run.conversation_id == conversation_id))
        db.delete(conv)
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

    attachment_root = settings.data_dir / "attachments"
    artifact_root = settings.data_dir / "artifacts"
    for row in attachments:
        _remove_under(attachment_root, Path(row.path).parent, prune_parent=True)
    for row in artifacts:
        _remove_under(artifact_root, Path(row.path).parent, prune_parent=True)
    for doc in temp_docs:
        _remove_under(settings.data_dir, Path(doc.path))
    _remove_under(settings.data_dir / "workspaces", settings.data_dir / "workspaces" / conversation_id)
    return True
