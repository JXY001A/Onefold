"""Agent 统一身份与权限策略：矩阵、工具暴露、执行拦截与管理员公共工具。"""

from __future__ import annotations

import asyncio

from sqlalchemy import select

from app.agent.policy import Action, DataScope, ResourceRef, authorize, build_access_context
from app.agent.tools import knowledge_public_tool as pub_tools
from app.agent.tools import registry
from app.agent.tools.tool_context import ToolContext, ToolScope
from app.capabilities import Capability
from app.config import settings
from app.db import SessionLocal
from app.models import KnowledgePage
from app.services.documents.knowledge_access import PUBLIC_OWNER_KEY
from app.services.knowledge import actions as action_service
from app.services.knowledge import publish as publish_service
from app.services.knowledge import store
from app.services.knowledge.serializers import publication_map
from tests.test_knowledge_base import _cleanup
from tests.test_knowledge_public import _cleanup_public


def _fake_embed(monkeypatch):
    monkeypatch.setattr(
        "app.services.knowledge.rag_sync.embed_texts",
        lambda texts: [[0.01] * settings.embed_dim for _ in texts],
    )


def test_policy_matrix_personal_public_temp(monkeypatch):
    member = build_access_context("user:m1", "member", conversation_id="conv-1")
    admin = build_access_context("user:a1", "admin")
    guest = build_access_context("guest:g1", "guest", conversation_id="conv-1")

    assert Capability.KNOWLEDGE_PUBLIC_MANAGE.value in admin.capabilities
    assert Capability.KNOWLEDGE_PUBLIC_MANAGE.value not in member.capabilities
    assert DataScope.PUBLIC in member.read_scopes
    assert DataScope.PERSONAL in member.read_scopes
    assert DataScope.TEMP in member.read_scopes

    personal_own = ResourceRef(DataScope.PERSONAL, "knowledge_page", "p1", owner_key="user:m1")
    personal_other = ResourceRef(DataScope.PERSONAL, "knowledge_page", "p2", owner_key="user:x1")
    public = ResourceRef(DataScope.PUBLIC, "knowledge_page", "pub1", owner_key=PUBLIC_OWNER_KEY)
    temp_own = ResourceRef(DataScope.TEMP, "document", "d1", owner_key="user:m1", conversation_id="conv-1")
    temp_other = ResourceRef(DataScope.TEMP, "document", "d2", owner_key="user:m1", conversation_id="conv-2")

    # 个人资源：只能读写自己的；管理员不能读他人个人资源
    assert authorize(member, Action.KNOWLEDGE_READ, personal_own).allowed
    assert not authorize(member, Action.KNOWLEDGE_READ, personal_other).allowed
    assert not authorize(admin, Action.KNOWLEDGE_READ, personal_other).allowed
    assert not authorize(guest, Action.KNOWLEDGE_MANAGE_PERSONAL, personal_own).allowed
    assert authorize(member, Action.KNOWLEDGE_MANAGE_PERSONAL, personal_own).allowed

    # 公共资源：普通用户只读，管理员可管理；公共页不能通过个人写接口修改
    assert authorize(member, Action.KNOWLEDGE_READ, public).allowed
    assert not authorize(member, Action.KNOWLEDGE_MANAGE_PUBLIC, public).allowed
    assert not authorize(member, Action.KNOWLEDGE_MANAGE_PERSONAL, public).allowed
    assert authorize(admin, Action.KNOWLEDGE_MANAGE_PUBLIC, public).allowed
    monkeypatch.setattr(settings, "public_kb_guest_read", False)
    guest_ctx = build_access_context("guest:g2", "guest")
    assert not authorize(guest_ctx, Action.KNOWLEDGE_READ, public).allowed
    monkeypatch.setattr(settings, "public_kb_guest_read", True)
    guest_ctx2 = build_access_context("guest:g3", "guest")
    assert authorize(guest_ctx2, Action.KNOWLEDGE_READ, public).allowed

    # 临时文档：仅同一会话
    assert authorize(member, Action.KNOWLEDGE_READ, temp_own).allowed
    assert not authorize(member, Action.KNOWLEDGE_READ, temp_other).allowed


def test_registry_hides_admin_tools_and_blocks_direct_execute():
    member = build_access_context("user:m2", "member")
    admin = build_access_context("user:a2", "admin")
    member_names = {
        spec["function"]["name"]
        for spec in registry.specs_for((), knowledge=True, guest=False, access=member)
    }
    admin_names = {
        spec["function"]["name"]
        for spec in registry.specs_for((), knowledge=True, guest=False, access=admin)
    }
    assert pub_tools.LIST_PUBLIC_KNOWLEDGE_PAGES not in member_names
    assert pub_tools.PUBLISH_PUBLIC_KNOWLEDGE_PAGE not in member_names
    assert pub_tools.LIST_PUBLIC_KNOWLEDGE_PAGES in admin_names
    assert pub_tools.PUBLISH_PUBLIC_KNOWLEDGE_PAGE in admin_names

    ctx = ToolContext(
        run_id="run-perm",
        query="test",
        step=1,
        scope=ToolScope(owner_key="user:m2", role="member", access=member),
    )
    result = asyncio.run(
        registry.execute(
            pub_tools.LIST_PUBLIC_KNOWLEDGE_PAGES,
            "{}",
            ctx,
            "call-perm",
        )
    )
    assert result.ok is False
    assert "权限不足" in (result.error or "")


def test_admin_public_agent_tools_require_confirmation(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-public-agent-src"
    admin = "user:kb-public-agent-admin"
    source_ids: list[str] = []
    _cleanup(owner)
    _cleanup(admin)
    try:
        with SessionLocal() as db:
            page, version = store.create_page(
                db,
                owner,
                title="公共 Agent 工具页",
                markdown_content="# 公共 Agent\n\n管理员通过 Agent 管理公共知识库。",
            )
            source_ids.append(page.id)
            publish_service.publish_version(db, owner, page.id, version.id)
            page_id = page.id

        member_scope = ToolScope(
            owner_key=owner,
            role="member",
            access=build_access_context(owner, "member"),
        )
        _, _, ok, error, _ = asyncio.run(
            pub_tools.run_list_public_knowledge_pages({}, member_scope)
        )
        assert ok is False and "管理员" in (error or "")

        admin_scope = ToolScope(
            owner_key=admin,
            conversation_id="conv-public-admin",
            role="admin",
            run_id="run-public-admin",
            access=build_access_context(admin, "admin", conversation_id="conv-public-admin", run_id="run-public-admin"),
        )
        text, _, ok, _, data = asyncio.run(
            pub_tools.run_publish_public_knowledge_page(
                {"source_page_id": page_id}, admin_scope
            )
        )
        assert ok and data and data["kind"] == "knowledge_confirmation"
        assert data["status"] == "pending"
        action_id = data["action_id"]

        with SessionLocal() as db:
            # 确认前公共库不存在对应副本
            assert publication_map(db, [page_id]).get(page_id) is None
            action = action_service.confirm_action(db, admin, action_id)
            assert action.status == "done", action.error
            db.expire_all()
            public_page = publication_map(db, [page_id]).get(page_id)
            assert public_page is not None
            assert public_page.owner_key == PUBLIC_OWNER_KEY
            public_id = public_page.id

        # 管理员 Agent 工具可列出并读取公共页
        _, _, ok, _, list_data = asyncio.run(
            pub_tools.run_list_public_knowledge_pages({}, admin_scope)
        )
        assert ok and any(item["id"] == public_id for item in list_data["items"])
        _, _, ok, _, read_data = asyncio.run(
            pub_tools.run_read_public_knowledge_page({"page_id": public_id}, admin_scope)
        )
        assert ok and "管理员通过 Agent 管理公共知识库" in read_data["content"]

        # 下架同样需要确认
        _, _, ok, _, data = asyncio.run(
            pub_tools.run_unpublish_public_knowledge_page(
                {"public_page_id": public_id}, admin_scope
            )
        )
        assert ok and data["status"] == "pending"
        with SessionLocal() as db:
            action = action_service.confirm_action(db, admin, data["action_id"])
            assert action.status == "done", action.error
            db.expire_all()
            archived = db.get(KnowledgePage, public_id)
            assert archived.status == "archived"
    finally:
        _cleanup_public(source_ids)
        _cleanup(owner)
        _cleanup(admin)
