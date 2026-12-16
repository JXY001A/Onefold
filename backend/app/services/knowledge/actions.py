"""会话流中的知识库待确认操作：创建请求、确认执行、取消与工具审计回写。"""

from __future__ import annotations

import json
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...knowledge_status import PageStatus
from ...models import (
    KnowledgeAction,
    KnowledgeCategory,
    KnowledgeCollection,
    KnowledgePage,
    ToolCall,
    now,
)
from ..documents.knowledge_access import PUBLIC_OWNER_KEY
from . import plan as plan_service
from . import publication
from . import publish as publish_service
from . import taxonomy
from .errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from .serializers import normalize_name

# 这些动作不会由 Agent 直接执行，必须在会话流里由用户点击确认
CONFIRM_ACTIONS = {
    "create_category",
    "merge_category",
    "delete_category",
    "archive_collection",
    "archive_page",
    "restore_page",
    "publish_public_page",
    "unpublish_public_page",
}


def serialize_action(action: KnowledgeAction) -> dict:
    return {
        "id": action.id,
        "action_type": action.action_type,
        "summary": action.summary,
        "status": action.status,
        "result": action.result_json or {},
        "error": action.error,
        "created_at": action.created_at,
        "decided_at": action.decided_at,
        "executed_at": action.executed_at,
    }


def _get_page(db: Session, owner_key: str, page_id: str) -> KnowledgePage:
    page = db.get(KnowledgePage, page_id)
    if page is None or page.owner_key != owner_key:
        raise KnowledgeNotFound("知识页不存在")
    return page


def _validate_request(db: Session, owner_key: str, action_type: str, payload: dict) -> None:
    if action_type == "create_category":
        name = str(payload.get("name") or "").strip()[:80]
        if not name:
            raise KnowledgeError("分类名称不能为空")
        parent_id = payload.get("parent_id") or None
        parent = taxonomy._ensure_category(db, owner_key, parent_id)
        if parent is not None and parent.parent_id is not None:
            raise KnowledgeError("分类最多 2 层，不能在二级分类下继续新建")
        taxonomy._check_name(db, owner_key, parent_id, name)
    elif action_type == "merge_category":
        source_id = str(payload.get("category_id") or "")
        target_id = str(payload.get("target_id") or "")
        if source_id == target_id:
            raise KnowledgeError("不能合并到自身")
        source = taxonomy._ensure_category(db, owner_key, source_id)
        target = taxonomy._ensure_category(db, owner_key, target_id)
        if source is None or target is None:
            raise KnowledgeNotFound("分类不存在")
        children = db.execute(
            select(KnowledgeCategory).where(
                KnowledgeCategory.owner_key == owner_key,
                KnowledgeCategory.parent_id == source_id,
            )
        ).scalars().all()
        if children and target.parent_id is not None:
            raise KnowledgeError("源分类下还有子分类，无法合并到二级分类")
        for child in children:
            existing = db.execute(
                select(KnowledgeCategory).where(
                    KnowledgeCategory.owner_key == owner_key,
                    KnowledgeCategory.parent_id == target_id,
                    KnowledgeCategory.normalized_name == child.normalized_name,
                    KnowledgeCategory.status == "active",
                    KnowledgeCategory.id != child.id,
                )
            ).scalar_one_or_none()
            if existing is not None:
                raise KnowledgeConflict(f"目标分类下已存在子分类「{child.name}」")
    elif action_type == "delete_category":
        category_id = str(payload.get("category_id") or "")
        cat = taxonomy._ensure_category(db, owner_key, category_id)
        if cat is None:
            raise KnowledgeNotFound("分类不存在")
        pages = db.execute(
            select(func.count(KnowledgePage.id)).where(
                KnowledgePage.owner_key == owner_key,
                KnowledgePage.category_id == category_id,
            )
        ).scalar_one()
        children = db.execute(
            select(func.count(KnowledgeCategory.id)).where(
                KnowledgeCategory.owner_key == owner_key,
                KnowledgeCategory.parent_id == category_id,
                KnowledgeCategory.status == "active",
            )
        ).scalar_one()
        if pages or children:
            raise KnowledgeConflict("分类下仍有页面或子分类，请先迁移页面或合并分类")
    elif action_type == "archive_collection":
        collection_id = str(payload.get("collection_id") or "")
        coll = db.get(KnowledgeCollection, collection_id)
        if coll is None or coll.owner_key != owner_key:
            raise KnowledgeNotFound("专题集不存在")
        if coll.status != "active":
            raise KnowledgeError("专题集已归档")
    elif action_type == "archive_page":
        page = _get_page(db, owner_key, str(payload.get("page_id") or ""))
        if page.status == PageStatus.ARCHIVED.value:
            raise KnowledgeError("知识页已归档")
    elif action_type == "restore_page":
        page = _get_page(db, owner_key, str(payload.get("page_id") or ""))
        if page.status != PageStatus.ARCHIVED.value:
            raise KnowledgeError("知识页未归档")
    elif action_type == "publish_public_page":
        source_id = str(payload.get("source_page_id") or "")
        source = db.get(KnowledgePage, source_id)
        if source is None:
            raise KnowledgeNotFound("来源知识页不存在")
        if source.owner_key == PUBLIC_OWNER_KEY:
            raise KnowledgeError("该页面已经是公共知识页")
        if source.status != PageStatus.PUBLISHED.value or not source.current_published_version_id:
            raise KnowledgeError("只能发布已发布状态的知识页")
    elif action_type == "unpublish_public_page":
        public_id = str(payload.get("public_page_id") or "")
        public_page = db.get(KnowledgePage, public_id)
        if public_page is None or public_page.owner_key != PUBLIC_OWNER_KEY:
            raise KnowledgeNotFound("公共知识页不存在")
        if public_page.status == PageStatus.ARCHIVED.value:
            raise KnowledgeError("公共知识页已下架")
    else:
        raise KnowledgeError(f"不支持的知识库操作：{action_type}")


def request_action(
    db: Session,
    owner_key: str,
    *,
    action_type: str,
    payload: dict,
    summary: str,
    conversation_id: str | None = None,
    run_id: str | None = None,
) -> KnowledgeAction:
    if action_type not in CONFIRM_ACTIONS:
        raise KnowledgeError(f"该操作无需确认：{action_type}")
    payload = dict(payload or {})
    _validate_request(db, owner_key, action_type, payload)
    action = KnowledgeAction(
        id=str(uuid4()),
        owner_key=owner_key,
        conversation_id=conversation_id,
        run_id=run_id,
        action_type=action_type,
        payload_json=payload,
        summary=(summary or "知识库操作").strip()[:500],
        status="pending",
        created_at=now(),
    )
    db.add(action)
    db.commit()
    db.refresh(action)
    return action


def request_plan(
    db: Session,
    owner_key: str,
    *,
    operations: list,
    conversation_id: str | None = None,
    run_id: str | None = None,
) -> tuple[KnowledgeAction, dict]:
    """校验整套调整方案，并生成唯一一张待确认卡片。"""
    result = plan_service.run_plan(db, owner_key, operations, execute=False)
    action = KnowledgeAction(
        id=str(uuid4()),
        owner_key=owner_key,
        conversation_id=conversation_id,
        run_id=run_id,
        action_type=plan_service.PLAN_ACTION,
        payload_json={"operations": operations},
        summary=result["summary"][:500],
        status="pending",
        created_at=now(),
    )
    db.add(action)
    db.commit()
    db.refresh(action)
    return action, result


def revise_action(db: Session, owner_key: str, action_id: str, feedback: str) -> KnowledgeAction:
    """用户对方案提出修改意见：原方案作废，由前端把意见发回 Agent 重新规划。"""
    text = (feedback or "").strip()
    if not text:
        raise KnowledgeError("请填写修改意见")
    if len(text) > 1000:
        raise KnowledgeError("修改意见不能超过 1000 字")
    action = get_action(db, owner_key, action_id)
    if action.status == "superseded":
        return action
    if action.status != "pending":
        raise KnowledgeConflict("该方案已处理，无法再修改")
    action.status = "superseded"
    action.decided_at = now()
    action.result_json = {"feedback": text, "summary": "已提交修改意见，原方案未执行"}
    action.error = None
    db.commit()
    _sync_tool_call(db, action)
    db.refresh(action)
    return action


def get_action(db: Session, owner_key: str, action_id: str) -> KnowledgeAction:
    action = db.get(KnowledgeAction, action_id)
    if action is None or action.owner_key != owner_key:
        raise KnowledgeNotFound("操作请求不存在")
    return action


def _sync_tool_call(db: Session, action: KnowledgeAction) -> None:
    """把确认结果回写到工具审计的 data_json，刷新会话历史时卡片仍显示最新状态。"""
    if not action.run_id:
        return
    rows = db.execute(select(ToolCall).where(ToolCall.run_id == action.run_id)).scalars().all()
    changed = False
    for row in rows:
        if not row.data_json:
            continue
        try:
            data = json.loads(row.data_json)
        except (TypeError, ValueError):
            continue
        if not isinstance(data, dict) or data.get("action_id") != action.id:
            continue
        data["status"] = action.status
        data["result"] = action.result_json or {}
        data["error"] = action.error
        row.data_json = json.dumps(data, ensure_ascii=False)
        changed = True
    if changed:
        db.commit()


def _execute(db: Session, owner_key: str, action: KnowledgeAction) -> dict:
    payload = action.payload_json or {}
    kind = action.action_type
    if kind == "create_category":
        cat = taxonomy.create_category(
            db,
            owner_key,
            name=str(payload.get("name") or ""),
            parent_id=payload.get("parent_id") or None,
            description=str(payload.get("description") or ""),
            aliases=payload.get("aliases") or [],
            created_by="agent",
        )
        return {
            "summary": f"已新建分类「{cat.name}」",
            "category_id": cat.id,
            "name": cat.name,
            "parent_id": cat.parent_id,
        }
    if kind == "merge_category":
        moved = taxonomy.merge_category(
            db, owner_key, str(payload.get("category_id") or ""), str(payload.get("target_id") or "")
        )
        return {
            "summary": f"已合并分类并迁移 {moved} 篇页面",
            "moved_pages": moved,
        }
    if kind == "delete_category":
        taxonomy.delete_category(db, owner_key, str(payload.get("category_id") or ""))
        return {"summary": "已删除分类", "category_id": payload.get("category_id")}
    if kind == "archive_collection":
        collection_id = str(payload.get("collection_id") or "")
        row = taxonomy.update_collection(db, owner_key, collection_id, status="archived")
        return {"summary": f"已归档专题集「{row.title}」", "collection_id": collection_id}
    if kind == "archive_page":
        page = _get_page(db, owner_key, str(payload.get("page_id") or ""))
        publish_service.archive_page(db, owner_key, page.id)
        return {"summary": f"已归档知识页「{page.title}」", "page_id": page.id}
    if kind == "restore_page":
        page = _get_page(db, owner_key, str(payload.get("page_id") or ""))
        publish_service.restore_page(db, owner_key, page.id)
        return {"summary": f"已恢复知识页「{page.title}」", "page_id": page.id}
    if kind == "publish_public_page":
        admin_id = owner_key.split(":", 1)[-1]
        result = publication.publish_public_page(
            db,
            admin_id,
            str(payload.get("source_page_id") or ""),
            version_id=payload.get("version_id") or None,
        )
        public_page = result["page"]
        version = result["version"]
        title = public_page.get("title") or "公共知识页"
        version_no = version["version_no"] if version else public_page.get("version_no", 1)
        return {
            "summary": f"已发布「{title}」到公共知识库 v{version_no}",
            "page_id": public_page["id"],
            "source_page_id": payload.get("source_page_id"),
            "sync_status": result.get("sync_status"),
        }
    if kind == "unpublish_public_page":
        admin_id = owner_key.split(":", 1)[-1]
        page = publication.unpublish_public_page(
            db, admin_id, str(payload.get("public_page_id") or "")
        )
        return {
            "summary": f"已从公共知识库下架「{page.get('title') or '公共知识页'}」",
            "page_id": page.get("id"),
        }
    raise KnowledgeError(f"不支持的知识库操作：{kind}")


def _confirm_plan(db: Session, owner_key: str, action: KnowledgeAction, timestamp) -> KnowledgeAction:
    action_id = action.id
    operations = (action.payload_json or {}).get("operations") or []
    sim = plan_service.run_plan(db, owner_key, operations, execute=True)
    action = get_action(db, owner_key, action_id)
    action.status = "done"
    action.result_json = {
        "summary": "已执行：" + sim["summary"],
        "details": sim["details"],
        "counts": sim["counts"],
        "created_categories": sim["created_categories"],
        "restored_page_ids": sim["restored_page_ids"],
    }
    action.error = None
    action.decided_at = timestamp
    action.executed_at = timestamp
    db.commit()
    # 恢复页面后按当前线上版本重建 RAG 索引；失败只记索引状态，不回滚页面恢复
    from .rag_sync import sync_published_page

    for page_id in sim["restored_page_ids"]:
        page = db.get(KnowledgePage, page_id)
        if page is not None:
            try:
                sync_published_page(db, page)
            except Exception:  # noqa: BLE001
                pass
    _sync_tool_call(db, action)
    db.refresh(action)
    return action


def confirm_action(db: Session, owner_key: str, action_id: str) -> KnowledgeAction:
    action = get_action(db, owner_key, action_id)
    if action.status == "done":
        return action
    if action.status == "cancelled":
        raise KnowledgeConflict("该操作已取消")
    if action.status == "superseded":
        raise KnowledgeConflict("该方案已被用户修改，请等待 Agent 重新规划")
    if action.status == "failed":
        raise KnowledgeConflict("该操作执行失败，请让 Agent 重新发起")
    timestamp = now()
    try:
        if action.action_type == plan_service.PLAN_ACTION:
            return _confirm_plan(db, owner_key, action, timestamp)
        result = _execute(db, owner_key, action)
        action = get_action(db, owner_key, action_id)
        action.status = "done"
        action.result_json = result
        action.error = None
        action.decided_at = timestamp
        action.executed_at = timestamp
        db.commit()
    except Exception as exc:  # noqa: BLE001 - 失败要落库成卡片状态，不抛 500
        db.rollback()
        action = get_action(db, owner_key, action_id)
        action.status = "failed"
        action.error = str(exc)[:500]
        action.decided_at = timestamp
        db.commit()
    _sync_tool_call(db, action)
    db.refresh(action)
    return action


def cancel_action(db: Session, owner_key: str, action_id: str) -> KnowledgeAction:
    action = get_action(db, owner_key, action_id)
    if action.status == "pending":
        action.status = "cancelled"
        action.decided_at = now()
        db.commit()
        _sync_tool_call(db, action)
    elif action.status != "cancelled":
        raise KnowledgeConflict("该操作已处理，无法取消")
    db.refresh(action)
    return action
