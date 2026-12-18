"""知识页 @ 引用、Agent 工具与引用元数据测试。"""

from __future__ import annotations

import shutil
from uuid import uuid4

from sqlalchemy import select

from app.agent.context.citation_registry import CitationRegistry
from app.agent.tools import registry
from app.agent.tools import knowledge_page_tool as kp
from app.agent.tools.tool_context import ToolScope
from app.config import settings
from app.db import SessionLocal
from app.models import Conversation, ConversationKnowledgeRef, KnowledgeAction, KnowledgeCategory, KnowledgePage, ToolCall
from app.rag.retrieve import RetrievedChunk
from app.services.knowledge import publish as publish_service
from app.services.knowledge import store
from app.services.knowledge import actions as action_service
from app.services.knowledge import taxonomy
from app.services.knowledge.chat_refs import KnowledgeRefError, bind_knowledge_refs
from app.services.sandbox import workspace
from app.services.knowledge.errors import KnowledgeConflict
from tests.test_knowledge_base import _cleanup


def _fake_embed(monkeypatch):
    monkeypatch.setattr("app.services.knowledge.rag_sync.embed_texts", lambda texts: [[0.01] * settings.embed_dim for _ in texts])


def test_chat_refs_bind_and_context(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-ref"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            page, version = store.create_page(
                db, owner, title="BM25 图解", markdown_content="# BM25\n\nBM25 是稀疏检索算法，包含 TF 与 IDF。"
            )
            publish_service.publish_version(db, owner, page.id, version.id)
        refs, text = bind_knowledge_refs(owner, "conv-1", "run-1", [page.id])
        assert refs and refs[0]["page_id"] == page.id
        assert "BM25 图解" in text and "page_id=" + page.id in text
        assert "BM25 是稀疏检索算法" in text
        with SessionLocal() as db:
            rows = db.execute(select(ConversationKnowledgeRef).where(ConversationKnowledgeRef.run_id == "run-1")).scalars().all()
            assert len(rows) == 1
            assert rows[0].page_id == page.id and rows[0].version_id == version.id
            db.query(ConversationKnowledgeRef).filter(ConversationKnowledgeRef.run_id == "run-1").delete()
            db.commit()
        try:
            bind_knowledge_refs("user:other", "conv-1", "run-2", [page.id])
            raise AssertionError("越权引用应失败")
        except KnowledgeRefError:
            pass
    finally:
        _cleanup(owner)


def test_knowledge_page_tools_create_and_update_pending_only(monkeypatch):
    owner = "user:kb-tools"
    _cleanup(owner)
    scope = ToolScope(owner_key=owner, conversation_id="conv-tools", run_id="run-tools", role="member")
    try:
        import asyncio

        text, summary, ok, error, data = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {
                    "title": "检索笔记",
                    "format": "markdown",
                    "summary": "摘要",
                    "markdown_content": "# 检索笔记\n\n第一版内容。",
                    "tags": ["检索"],
                },
                scope,
            )
        )
        assert ok and data["kind"] == "knowledge_page_draft"
        page_id, version_id = data["page_id"], data["version_id"]
        with SessionLocal() as db:
            page = db.get(KnowledgePage, page_id)
            assert page.status == "inbox"
            assert page.current_published_version_id is None
            assert page.pending_version_id == version_id
            assert page.category_id is None

        # 发布 v1，再用工具修改应只生成 pending v2
        with SessionLocal() as db:
            publish_service.publish_version(db, owner, page_id, version_id)
        text, summary, ok, error, data = asyncio.run(
            kp.run_read_knowledge_page({"page_id": page_id}, scope)
        )
        assert ok and "第一版内容" in text and data["version_status"] == "published"
        text, summary, ok, error, data = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {
                    "page_id": page_id,
                    "base_version_id": version_id,
                    "markdown_content": "# 检索笔记\n\n第二版内容。",
                    "change_summary": "补充第二版",
                },
                scope,
            )
        )
        assert ok, text
        v2 = data["version_id"]
        assert data["version_status"] == "pending" and v2 != version_id
        with SessionLocal() as db:
            page = db.get(KnowledgePage, page_id)
            assert page.current_published_version_id == version_id
            assert page.pending_version_id == v2
            assert db.get(KnowledgePage, page_id).title == "检索笔记"

        # 基于过期版本继续修改：应提示冲突
        stale = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {"page_id": page_id, "base_version_id": "old-version", "markdown_content": "x"},
                scope,
            )
        )
        assert stale[2] is False and "冲突" in stale[0] or "过期" in stale[0] or "失败" in stale[0]

        # 游客不提供工具且调用被拒绝
        guest_scope = ToolScope(owner_key="guest:g1", role="guest")
        guest_result = asyncio.run(
            kp.run_list_knowledge_pages({"query": "检索"}, guest_scope)
        )
        assert guest_result[2] is False
        specs = registry.specs_for([], history=False, memory=False, knowledge=True, guest=True)
        names = {spec["function"]["name"] for spec in specs}
        assert kp.SAVE_KNOWLEDGE_PAGE_DRAFT not in names
        specs = registry.specs_for([], history=False, memory=False, knowledge=True, guest=False)
        names = {spec["function"]["name"] for spec in specs}
        assert {kp.LIST_KNOWLEDGE_PAGES, kp.READ_KNOWLEDGE_PAGE, kp.SAVE_KNOWLEDGE_PAGE_DRAFT, kp.UPDATE_KNOWLEDGE_PAGE_META} <= names

        # 列表工具能按关键词找到页面
        search = asyncio.run(kp.run_list_knowledge_pages({"query": "检索笔记"}, scope))
        assert search[2] and search[4]["items"][0]["id"] == page_id
    finally:
        _cleanup(owner)


def test_citation_registry_contains_knowledge_page_metadata():
    registry_ = CitationRegistry()
    chunk = RetrievedChunk(
        chunk_id="chunk-1",
        document_id="doc-1",
        text="正文",
        filename="BM25.md",
        heading_path="BM25 / TF",
        kb_id="kb-1",
        scope="personal",
        page_id="page-1",
        version_id="ver-2",
        section_anchor="BM25 / TF",
    )
    cid = registry_.add(chunk)
    item = registry_.items()[0]
    assert cid == "c1"
    assert item["kind"] == "knowledge_page"
    assert item["page_id"] == "page-1"
    assert item["version_id"] == "ver-2"
    assert item["section_anchor"] == "BM25 / TF"
    assert item["url"].startswith("/knowledge/pages/page-1")


def test_meta_update_and_unified_plan_confirmation():
    import asyncio

    from app.agent.tools import knowledge_taxonomy_tool as kt

    owner = "user:kb-manage"
    _cleanup(owner)
    scope = ToolScope(owner_key=owner, conversation_id="conv-manage", run_id="run-manage", role="member")
    try:
        with SessionLocal() as db:
            page, _ = store.create_page(db, owner, title="待分类页面", markdown_content="# 页面\n\n内容")
            page2, _ = store.create_page(db, owner, title="第二页面", markdown_content="# 第二页\n\n内容")
        # 一次 submit_plan 提交完整计划，只生成一张确认卡片
        operations = [
            {"type": "create_category", "key": "math", "name": "数学基础", "description": "数学大类"},
            {"type": "create_category", "key": "prob", "name": "概率与统计", "parent_key": "math"},
            {"type": "assign_pages", "page_ids": [page.id], "category_key": "prob"},
            {"type": "create_category", "key": "tmp", "name": "临时空分类"},
            {"type": "delete_category", "category_key": "tmp"},
        ]
        _, _, ok, _, data = asyncio.run(
            kt.run_manage_knowledge_taxonomy({"action": "submit_plan", "operations": operations}, scope)
        )
        assert ok, data
        assert data["kind"] == "knowledge_confirmation" and data["status"] == "pending"
        assert data["action_type"] == "apply_plan"
        assert len(data["details"]) == 5
        action_id = data["action_id"]
        with SessionLocal() as db:
            assert db.get(KnowledgeAction, action_id).status == "pending"
            assert db.query(KnowledgeCategory).filter(KnowledgeCategory.owner_key == owner).count() == 0
            assert db.get(KnowledgePage, page.id).category_id is None
            db.add(
                ToolCall(
                    id="tc-manage",
                    run_id="run-manage",
                    tool_name=kt.MANAGE_KNOWLEDGE_TAXONOMY,
                    data_json=__import__("json").dumps({"action_id": action_id, "kind": "knowledge_confirmation"}),
                )
            )
            db.commit()
        with SessionLocal() as db:
            action = action_service.confirm_action(db, owner, action_id)
            assert action.status == "done"
            cats = db.query(KnowledgeCategory).filter(KnowledgeCategory.owner_key == owner).all()
            assert {c.name for c in cats} == {"数学基础", "概率与统计"}
            prob = next(c for c in cats if c.name == "概率与统计")
            math = next(c for c in cats if c.name == "数学基础")
            assert prob.parent_id == math.id
            math_id = math.id
            assert db.get(KnowledgePage, page.id).category_id == prob.id
            tc = db.get(ToolCall, "tc-manage")
            assert '"done"' in (tc.data_json or "")
            category_id = prob.id
            # 第二次：用户填写修改意见使方案作废，不执行
            _, _, ok, _, plan2 = asyncio.run(
                kt.run_manage_knowledge_taxonomy(
                    {"action": "submit_plan", "operations": [{"type": "assign_pages", "page_ids": [page2.id], "category_id": category_id}]},
                    scope,
                )
            )
            assert ok and plan2["status"] == "pending"
            revised = action_service.revise_action(db, owner, plan2["action_id"], "先别动第二页，改归到数学基础")
            assert revised.status == "superseded" and revised.result_json["feedback"].startswith("先别动")
            assert db.get(KnowledgePage, page2.id).category_id is None
            try:
                action_service.confirm_action(db, owner, plan2["action_id"])
                raise AssertionError("已修改方案不应能确认")
            except KnowledgeConflict:
                pass
            # 第三次：归档/恢复同一方案同样由单卡片确认
            _, _, ok, _, plan3 = asyncio.run(
                kt.run_manage_knowledge_taxonomy(
                    {"action": "submit_plan", "operations": [{"type": "archive_page", "page_id": page.id}]},
                    scope,
                )
            )
            assert ok
            assert action_service.cancel_action(db, owner, plan3["action_id"]).status == "cancelled"
            assert db.get(KnowledgePage, page.id).status != "archived"
            _, _, ok, _, plan4 = asyncio.run(
                kt.run_manage_knowledge_taxonomy(
                    {"action": "submit_plan", "operations": [{"type": "archive_page", "page_id": page.id}]},
                    scope,
                )
            )
            assert action_service.confirm_action(db, owner, plan4["action_id"]).status == "done"
            assert db.get(KnowledgePage, page.id).status == "archived"
            _, _, ok, _, plan5 = asyncio.run(
                kt.run_manage_knowledge_taxonomy(
                    {"action": "submit_plan", "operations": [{"type": "restore_page", "page_id": page.id}]},
                    scope,
                )
            )
            assert action_service.confirm_action(db, owner, plan5["action_id"]).status == "done"
            assert db.get(KnowledgePage, page.id).status != "archived"

        # 元信息批量更新直接生效（不需要确认）
        _, _, ok, _, meta = asyncio.run(
            kp.run_update_knowledge_page_meta(
                {"updates": [{"page_id": page2.id, "category_id": category_id, "tags": ["数学", "基础"]}]},
                scope,
            )
        )
        assert ok, meta
        with SessionLocal() as db:
            assert db.get(KnowledgePage, page2.id).category_id == category_id
        listed = asyncio.run(kp.run_list_knowledge_pages({"query": "第二页面"}, scope))
        assert listed[2] and "概率与统计" in listed[4]["items"][0]["category_path"]

        # overview 返回分类/专题集/标签
        overview = asyncio.run(kt.run_manage_knowledge_taxonomy({"action": "overview"}, scope))
        assert overview[2] and overview[4]["kind"] == "knowledge_taxonomy"
        assert any(cat["name"] == "数学基础" for cat in overview[4]["categories"])

        # 非空分类删除在提交方案前就被校验拦截
        _, _, ok, _, _ = asyncio.run(
            kt.run_manage_knowledge_taxonomy(
                {"action": "submit_plan", "operations": [{"type": "delete_category", "category_id": category_id}]},
                scope,
            )
        )
        assert ok is False
        # 同一方案可以先迁移页面再删除已被腾空的分类
        _, _, ok, _, move_delete = asyncio.run(
            kt.run_manage_knowledge_taxonomy(
                {
                    "action": "submit_plan",
                    "operations": [
                        {"type": "create_category", "key": "new_home", "name": "新家", "parent_id": math_id},
                        {"type": "assign_pages", "page_ids": [page.id, page2.id], "category_key": "new_home"},
                        {"type": "delete_category", "category_id": category_id},
                    ],
                },
                scope,
            )
        )
        assert ok, move_delete
        with SessionLocal() as db:
            done = action_service.confirm_action(db, owner, move_delete["action_id"])
            assert done.status == "done"
            assert db.get(KnowledgeCategory, category_id) is None
            new_home = next(c for c in db.query(KnowledgeCategory).filter_by(owner_key=owner, name="新家").all())
            assert db.get(KnowledgePage, page.id).category_id == new_home.id
            assert db.get(KnowledgePage, page2.id).category_id == new_home.id
    finally:
        with SessionLocal() as db:
            db.query(ToolCall).filter(ToolCall.id == "tc-manage").delete()
            db.commit()
        _cleanup(owner)


def test_tool_data_datetime_is_json_safe():
    import json

    from app.agent.tools import knowledge_taxonomy_tool as kt
    from app.agent.tools.tool_context import json_safe

    owner = "user:kb-safe"
    _cleanup(owner)
    scope = ToolScope(owner_key=owner, conversation_id="conv-safe", run_id="run-safe", role="member")
    try:
        import asyncio

        with SessionLocal() as db:
            store.create_page(db, owner, title="日期序列化页面", markdown_content="# x\n\n内容")
        _, _, ok, _, overview = asyncio.run(kt.run_manage_knowledge_taxonomy({"action": "overview"}, scope))
        assert ok
        # 原始数据含 ORM 序列化的 datetime，经过 json_safe 后必须能直接 json.dumps
        serialized = json.dumps(json_safe(overview), ensure_ascii=False)
        assert "categories" in serialized
        listed = asyncio.run(kp.run_list_knowledge_pages({"query": "日期序列化"}, scope))
        assert listed[2]
        json.dumps(json_safe(listed[4]), ensure_ascii=False)
    finally:
        _cleanup(owner)


def test_html_single_file_inlined_and_enforced():
    import asyncio

    from app.services.knowledge import bundles as bundle_service
    from app.services.knowledge import store as store_module

    owner = "user:kb-single-file"
    _cleanup(owner)
    scope = ToolScope(owner_key=owner, conversation_id="conv-html", run_id="run-html", role="member")
    try:
        # Agent 保存 HTML 时拒绝依赖 assets 的单文件外部依赖
        bad_html = '<html><head><link rel="stylesheet" href="assets/style.css"></head><body><h1>x</h1></body></html>'
        result = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {"title": "坏 HTML", "format": "html", "html_content": bad_html}, scope
            )
        )
        assert result[2] is False and "单文件" in result[0]
        # 外部 CSS url 仍应拒绝
        external_css = '<html><head><style>body{background:url("https://cdn.example/x.png")}</style></head><body>x</body></html>'
        external_result = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {"title": "外部样式 HTML", "format": "html", "html_content": external_css}, scope
            )
        )
        assert external_result[2] is False and "单文件" in external_result[0]
        # 内联 JS 中的 URL(...) 不能被误判为 CSS url()
        js_url_html = (
            '<html><head><style>.demo{width:720px;margin:0 auto}</style></head>'
            '<body><h1>脚本 URL 校验</h1>'
            '<script>const u = Url(o.id, t.options.baseURL); const s = \'<link href="https://example.com">\';</script>'
            '</body></html>'
        )
        js_url_result = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {"title": "脚本 URL HTML", "format": "html", "html_content": js_url_html}, scope
            )
        )
        assert js_url_result[2] is True, js_url_result[0]
        # 自包含 HTML 可以保存
        good_html = '<html><head><style>body{color:#111}</style></head><body><h1>自包含</h1><script>window.x=1</script></body></html>'
        result = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {"title": "好 HTML", "format": "html", "html_content": good_html}, scope
            )
        )
        assert result[2] is True
        # 历史多文件资源包：输出入口 HTML 时内联 CSS / JS / 图片
        with SessionLocal() as db:
            html = '<link rel="stylesheet" href="assets/style.css"><script src="assets/app.js"></script><img src="assets/pic.png"><h1>old</h1>'
            bundle = bundle_service.save_bundle(
                db,
                owner,
                {
                    "page.html": html.encode("utf-8"),
                    "assets/style.css": b"body{background:url(pic.png)}",
                    "assets/app.js": b"console.log(1)",
                    "assets/pic.png": b"PNGDATA",
                },
                root_entry="page.html",
            )
            rendered = bundle_service.render_html_with_inlined_assets(db, bundle.id, "page.html")
            assert '<style data-source="assets/style.css">' in rendered
            assert "body{background:url(data:image/png;base64," in rendered
            assert "console.log(1)" in rendered
            assert 'src="assets/' not in rendered
            assert "data:image/png;base64," in rendered
    finally:
        _cleanup(owner)


def test_preview_html_theme_and_layout_sync():
    from app.services.knowledge import bundles as bundle_service

    owner = "user:kb-theme"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            html = '<html lang="zh-CN" data-theme="light"><head><style>body{color:var(--fg)}</style></head><body><h1>主题测试</h1></body></html>'
            bundle = bundle_service.save_bundle(db, owner, {"page.html": html.encode("utf-8")}, root_entry="page.html")
            dark = bundle_service.render_html_with_inlined_assets(db, bundle.id, "page.html", theme="dark")
            assert 'data-theme="dark"' in dark
            assert "knowledge-theme-sync" in dark
            assert "knowledge-preview-fit" in dark
            light = bundle_service.render_html_with_inlined_assets(db, bundle.id, "page.html", theme="light")
            assert 'data-theme="light"' in light
            assert "color-scheme: light" in light
    finally:
        _cleanup(owner)


def test_draft_receipt_status_synced_on_publish_and_discard(monkeypatch):
    import asyncio
    import json
    from uuid import uuid4

    _fake_embed(monkeypatch)
    owner = "user:kb-receipt-status"
    _cleanup(owner)
    scope = ToolScope(owner_key=owner, conversation_id="conv-receipt", run_id="run-receipt", role="member")
    tool_ids: list[str] = []
    try:
        _, _, ok, _, draft = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {"title": "发布回执", "markdown_content": "# 回执\n\n第一版内容"},
                scope,
            )
        )
        assert ok
        publish_tc_id = str(uuid4())
        with SessionLocal() as db:
            db.add(
                ToolCall(
                    id=publish_tc_id,
                    run_id="run-receipt",
                    tool_name="save_knowledge_page_draft",
                    args_json="{}",
                    result_summary="",
                    data_json=json.dumps(draft, ensure_ascii=False),
                    status="ok",
                    elapsed_ms=0,
                )
            )
            db.commit()
            publish_service.publish_version(db, owner, draft["page_id"], draft["version_id"])
            row = db.get(ToolCall, publish_tc_id)
            assert json.loads(row.data_json)["version_status"] == "published"
        tool_ids.append(publish_tc_id)

        _, _, ok, _, dropped = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {"title": "放弃回执", "markdown_content": "# 回执\n\n待放弃内容"},
                scope,
            )
        )
        assert ok
        discard_tc_id = str(uuid4())
        with SessionLocal() as db:
            db.add(
                ToolCall(
                    id=discard_tc_id,
                    run_id="run-receipt",
                    tool_name="save_knowledge_page_draft",
                    args_json="{}",
                    result_summary="",
                    data_json=json.dumps(dropped, ensure_ascii=False),
                    status="ok",
                    elapsed_ms=0,
                )
            )
            db.commit()
            publish_service.discard_pending(db, owner, dropped["page_id"], dropped["version_id"])
            row = db.get(ToolCall, discard_tc_id)
            assert json.loads(row.data_json)["version_status"] == "discarded"
        tool_ids.append(discard_tc_id)
    finally:
        if tool_ids:
            with SessionLocal() as db:
                db.query(ToolCall).filter(ToolCall.id.in_(tool_ids)).delete(synchronize_session=False)
                db.commit()
        _cleanup(owner)


def test_html_read_exports_source_to_workspace_for_editing(monkeypatch):
    """HTML 知识页读取应导出完整源码到工作区，并支持按工作区路径保存修改草稿。"""
    import asyncio

    _fake_embed(monkeypatch)
    owner = "user:kb-html-edit"
    conversation_id = str(uuid4())
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            db.add(Conversation(id=conversation_id, owner_key=owner))
            db.commit()
        scope = ToolScope(
            owner_key=owner,
            conversation_id=conversation_id,
            run_id="run-html-edit",
            role="member",
        )
        original_html = (
            '<html><head><style>.demo{width:1200px;margin:0 auto}</style></head>'
            '<body><h1>Softmax 演示</h1><script>window.demo=1</script></body></html>'
        )
        _, _, ok, _, created = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {
                    "title": "可编辑 HTML",
                    "format": "html",
                    "html_content": original_html,
                },
                scope,
            )
        )
        assert ok, created
        page_id, version_id = created["page_id"], created["version_id"]
        with SessionLocal() as db:
            publish_service.publish_version(db, owner, page_id, version_id)

        text, _, ok, error, detail = asyncio.run(
            kp.run_read_knowledge_page({"page_id": page_id}, scope)
        )
        assert ok, error
        source_path = detail["source_path"]
        assert source_path == f"/workspace/knowledge-pages/{page_id}-v1.html"
        assert source_path in text
        raw = workspace.read_bytes(owner, conversation_id, frozenset(), source_path)["data"]
        assert raw.decode("utf-8") == original_html

        # 模拟 Agent 在沙箱/工作区精确修改 CSS，避免整页 HTML 进入模型上下文
        modified = raw.decode("utf-8").replace("width:1200px", "width:720px")
        workspace.write_bytes(owner, conversation_id, frozenset(), source_path, modified.encode("utf-8"))
        text, _, ok, error, saved = asyncio.run(
            kp.run_save_knowledge_page_draft(
                {
                    "page_id": page_id,
                    "base_version_id": version_id,
                    "workspace_html_path": source_path,
                    "change_summary": "缩窄演示区宽度",
                },
                scope,
            )
        )
        assert ok, text or error
        assert saved["version_status"] == "pending"
        with SessionLocal() as db:
            from app.models import KnowledgePageVersion
            from app.services.knowledge.bundles import bundle_text

            pending = db.get(KnowledgePageVersion, saved["version_id"])
            html = bundle_text(db, pending.bundle_id, pending.html_entry_path)
            assert "width:720px" in html and "window.demo=1" in html
            assert db.get(KnowledgePage, page_id).current_published_version_id == version_id
    finally:
        shutil.rmtree(workspace.workspace_dir(conversation_id), ignore_errors=True)
        with SessionLocal() as db:
            from sqlalchemy import delete
            db.execute(delete(Conversation).where(Conversation.id == conversation_id))
            db.commit()
        _cleanup(owner)
