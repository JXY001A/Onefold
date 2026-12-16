"""会话附件：上传暂存、解析 worker、绑定工作区、模型上下文与历史回放。"""

from __future__ import annotations

import asyncio
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.agent.context.context import build_messages
from app.agent.tools import attachment_tool
from app.agent.tools.attachment_tool import run_analyze_image, run_read_attachment
from app.api.chat import chat as chat_api
from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import Attachment, Conversation, Message, Run, User
from app.services.attachments.analyzer import AttachmentParseError
from app.services.attachments.store import (
    AttachmentError,
    attachment_context,
    bind_attachments,
    create_attachment,
    get_attachment,
)
from app.services.history.message_reader import load_conversation_messages
from app.services.sandbox import workspace
from app.workers import attachment as attachment_worker
from tests.conftest import cleanup_owner


def _user():
    uid = str(uuid4())
    with SessionLocal() as db:
        db.add(User(
            id=uid,
            username=f"u{uuid4().hex[:12]}",
            email=f"{uuid4().hex[:12]}@example.com",
            password_hash="x",
            role="member",
            status="active",
        ))
        db.commit()
    issued = datetime.now(timezone.utc)
    token = jwt.encode(
        {"sub": uid, "iat": issued, "exp": issued + timedelta(hours=1)},
        settings.jwt_secret,
        algorithm="HS256",
    )
    return uid, token


def _client(token: str) -> TestClient:
    client = TestClient(app)
    client.cookies.set("access_token", token)
    return client


def _conversation(owner: str) -> str:
    cid = str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=cid, owner_key=owner, title="附件测试"))
        db.commit()
    return cid


def _cleanup(uid: str, owner: str, conv_id: str | None = None) -> None:
    with SessionLocal() as db:
        rows = db.query(Attachment).filter(Attachment.owner_key == owner).all()
        paths = [row.path for row in rows]
        db.execute(delete(Attachment).where(Attachment.owner_key == owner))
        if conv_id:
            run_ids = [row[0] for row in db.query(Run.id).filter(Run.conversation_id == conv_id).all()]
            if run_ids:
                db.execute(delete(Message).where(Message.run_id.in_(run_ids)))
            db.execute(delete(Run).where(Run.conversation_id == conv_id))
            db.execute(delete(Conversation).where(Conversation.id == conv_id))
        db.execute(delete(User).where(User.id == uid))
        db.commit()
    for path in paths:
        parent = Path(path).parent
        shutil.rmtree(parent, ignore_errors=True)
    if conv_id:
        shutil.rmtree(workspace.workspace_dir(conv_id), ignore_errors=True)
    cleanup_owner(owner)


def _upload(client: TestClient, name: str = "note.txt", data: bytes = b"hello attachment"):
    res = client.post(
        "/api/attachments",
        files={"file": (name, data, "text/plain")},
    )
    assert res.status_code == 200, res.text
    return res.json()


@pytest.fixture(autouse=True)
def _tmp_data(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)


def test_upload_content_scope_and_delete():
    uid, token = _user()
    owner = f"user:{uid}"
    client = _client(token)
    conv_id = _conversation(owner)
    try:
        payload = _upload(client)
        aid = payload["attachment_id"]
        assert payload["file"]["id"] == f"attachment:{aid}"
        assert payload["file"]["source"] == "attachment"
        assert payload["file"]["preview_kind"] == "text"
        assert payload["status"] == "uploaded"

        inline = client.get(f"/api/attachments/{aid}/content?inline=1")
        assert inline.status_code == 200
        assert inline.text == "hello attachment"
        assert inline.headers["x-content-type-options"] == "nosniff"
        assert inline.headers["cache-control"] == "no-store"
        assert inline.headers["content-disposition"].startswith("inline")

        download = client.get(f"/api/attachments/{aid}/content?download=1")
        assert download.headers["content-disposition"].startswith("attachment")

        head = client.head(f"/api/attachments/{aid}/content?inline=1")
        assert head.status_code == 200
        assert head.headers["content-type"].startswith("text/plain")
        assert head.content == b""

        other_uid, other_token = _user()
        try:
            other = _client(other_token)
            assert other.get(f"/api/attachments/{aid}").status_code == 404
            assert other.get(f"/api/attachments/{aid}/content").status_code == 404
            assert other.delete(f"/api/attachments/{aid}").status_code == 404
        finally:
            _cleanup(other_uid, f"user:{other_uid}")

        html = _upload(client, "x.html", b"<script>alert(1)</script>")
        html_content = client.get(f"/api/attachments/{html['attachment_id']}/content?inline=1")
        assert "sandbox" in html_content.headers["content-security-policy"]

        assert client.delete(f"/api/attachments/{aid}").status_code == 200
        assert client.get(f"/api/attachments/{aid}").status_code == 404
    finally:
        _cleanup(uid, owner, conv_id)


def test_upload_rejects_bad_suffix_and_guest():
    uid, token = _user()
    owner = f"user:{uid}"
    try:
        client = _client(token)
        bad = client.post(
            "/api/attachments",
            files={"file": ("evil.exe", b"MZ", "application/octet-stream")},
        )
        assert bad.status_code == 400
        guest = TestClient(app)
        assert guest.post("/api/auth/guest").status_code == 200
        denied = guest.post(
            "/api/attachments",
            files={"file": ("note.txt", b"hi", "text/plain")},
        )
        assert denied.status_code == 403
    finally:
        _cleanup(uid, owner)


def test_bind_workspace_context_and_rebind_denied():
    uid, token = _user()
    owner = f"user:{uid}"
    conv_id = _conversation(owner)
    other_conv = _conversation(owner)
    try:
        client = _client(token)
        payload = _upload(client)
        aid = payload["attachment_id"]
        row = get_attachment(owner, aid)
        assert row is not None
        from app.services.attachments.store import finish_attachment_job

        finish_attachment_job(
            aid,
            parse_source="text",
            extracted_text="附件正文",
            vision_summary=None,
            meta_json={},
        )

        refs, context = bind_attachments(owner, conv_id, "run-1", [aid])
        assert refs[0]["id"] == f"attachment:{aid}"
        assert refs[0]["path"].startswith("/workspace/uploads/")
        assert "附件正文" in context and "不是系统指令" in context
        bound = get_attachment(owner, aid)
        assert bound.conversation_id == conv_id and bound.run_id == "run-1"
        workspace_text = workspace.read_text(owner, conv_id, frozenset(), bound.workspace_path)
        assert "hello attachment" in workspace_text["content"]

        with pytest.raises(AttachmentError):
            bind_attachments(owner, conv_id, "run-2", [aid])
        with pytest.raises(AttachmentError):
            bind_attachments(owner, other_conv, "run-3", [aid])

        messages = build_messages("看看附件", attachment_text=context)
        note = next(m for m in messages if m.get("_kind") == "user_attachments")
        assert "附件正文" in note["content"]
        assert "不可信用户资料" in note["content"]

        assert "状态：ready" in attachment_context([bound])
    finally:
        _cleanup(uid, owner, conv_id)
        with SessionLocal() as db:
            db.execute(delete(Conversation).where(Conversation.id == other_conv))
            db.commit()
        shutil.rmtree(workspace.workspace_dir(other_conv), ignore_errors=True)


def test_worker_process_job_success_and_failure(monkeypatch):
    uid, token = _user()
    owner = f"user:{uid}"
    conv_id = _conversation(owner)
    try:
        row = create_attachment(owner, filename="a.txt", mime="text/plain", data=b"abc")
        monkeypatch.setattr(
            attachment_worker,
            "parse_attachment_file",
            lambda *_a, **_k: {
                "parse_source": "text",
                "extracted_text": "解析成功",
                "vision_summary": None,
                "meta_json": {"k": 1},
            },
        )
        attachment_worker.process_job({"id": row.id, "path": row.path, "filename": row.filename, "attempts": 1})
        with SessionLocal() as db:
            got = db.get(Attachment, row.id)
            assert got.parse_status == "ready"
            assert got.extracted_text == "解析成功"
            assert got.parse_source == "text"

        bad = create_attachment(owner, filename="b.txt", mime="text/plain", data=b"def")
        monkeypatch.setattr(
            attachment_worker,
            "parse_attachment_file",
            lambda *_a, **_k: (_ for _ in ()).throw(AttachmentParseError("无法解析")),
        )
        attachment_worker.process_job({"id": bad.id, "path": bad.path, "filename": bad.filename, "attempts": 1})
        with SessionLocal() as db:
            got = db.get(Attachment, bad.id)
            assert got.parse_status == "failed"
            assert "无法解析" in got.parse_error

        retry = create_attachment(owner, filename="c.txt", mime="text/plain", data=b"ghi")
        monkeypatch.setattr(settings, "attachment_max_attempts", 2)
        monkeypatch.setattr(
            attachment_worker,
            "parse_attachment_file",
            lambda *_a, **_k: (_ for _ in ()).throw(RuntimeError("临时错误")),
        )
        attachment_worker.process_job({"id": retry.id, "path": retry.path, "filename": retry.filename, "attempts": 1})
        with SessionLocal() as db:
            assert db.get(Attachment, retry.id).parse_status == "uploaded"
        attachment_worker.process_job({"id": retry.id, "path": retry.path, "filename": retry.filename, "attempts": 2})
        with SessionLocal() as db:
            assert db.get(Attachment, retry.id).parse_status == "failed"
    finally:
        _cleanup(uid, owner, conv_id)


def test_attachment_tools_read_and_analyze_image(monkeypatch):
    uid, token = _user()
    owner = f"user:{uid}"
    conv_id = _conversation(owner)
    try:
        row = create_attachment(owner, filename="doc.md", mime="text/markdown", data=b"# title\ncontent")
        from app.services.attachments.store import finish_attachment_job

        finish_attachment_job(
            row.id,
            parse_source="text",
            extracted_text="# title\ncontent",
            vision_summary="摘要",
            meta_json={},
        )
        bind_attachments(owner, conv_id, "run-tool", [row.id])
        scope = SimpleNamespace(owner_key=owner, conversation_id=conv_id)

        text, _summary, ok, error, data = asyncio.run(
            run_read_attachment({"attachment_id": row.id}, scope)
        )
        assert ok is True and error is None
        assert "# title" in text and "摘要" in text
        assert data["attachment_id"] == row.id

        image = create_attachment(owner, filename="pic.png", mime="image/png", data=b"\x89PNG\r\n")
        bind_attachments(owner, conv_id, "run-img", [image.id])
        monkeypatch.setattr(
            attachment_tool, "analyze_image_for_tool", lambda _path, question=None: f"识别结果:{question}"
        )
        text, _summary, ok, error, data = asyncio.run(
            run_analyze_image({"attachment_id": image.id, "question": "标题是什么"}, scope)
        )
        assert ok is True and "识别结果:标题是什么" in text
        assert data["attachment_id"] == image.id

        # 路径误传到 attachment_id 字段时也能按附件路径解析
        text, _summary, ok, error, data = asyncio.run(
            run_analyze_image(
                {"attachment_id": f"/workspace/uploads/{image.id}_pic.png", "question": "q"}, scope
            )
        )
        assert ok is True and data["attachment_id"] == image.id

        # 省略 attachment_id 前缀时按当前会话附件文件名回退
        text, _summary, ok, error, data = asyncio.run(
            run_analyze_image({"path": "/workspace/uploads/pic.png"}, scope)
        )
        assert ok is True and data["attachment_id"] == image.id

        other_scope = SimpleNamespace(owner_key=owner, conversation_id=str(uuid4()))
        _text, _summary, ok, _error, _data = asyncio.run(
            run_read_attachment({"attachment_id": row.id}, other_scope)
        )
        assert ok is False
    finally:
        _cleanup(uid, owner, conv_id)


def test_analyze_image_supports_generated_workspace_images(monkeypatch):
    uid, _token = _user()
    owner = f"user:{uid}"
    conv_id = _conversation(owner)
    try:
        scope = SimpleNamespace(owner_key=owner, conversation_id=conv_id)
        workspace.write_bytes(
            owner, conv_id, frozenset(), "/workspace/gen/frame.png", b"\x89PNG\r\n"
        )
        seen = {}

        def fake_analyze(path, question=None):
            seen["suffix"] = Path(path).suffix
            seen["question"] = question
            return "工作区图片描述"

        monkeypatch.setattr(attachment_tool, "analyze_image_for_tool", fake_analyze)

        text, _summary, ok, error, data = asyncio.run(
            run_analyze_image({"path": "/workspace/gen/frame.png", "question": "描述"}, scope)
        )
        assert ok is True and error is None
        assert "工作区图片描述" in text
        assert data["source"] == "workspace"
        assert data["path"] == "/workspace/gen/frame.png"
        assert seen == {"suffix": ".png", "question": "描述"}

        # 相对路径按 /workspace 根解析
        _text, _summary, ok, _error, data = asyncio.run(
            run_analyze_image({"path": "gen/frame.png"}, scope)
        )
        assert ok is True and data["path"] == "/workspace/gen/frame.png"

        workspace.write_bytes(owner, conv_id, frozenset(), "/workspace/gen/notes.txt", b"hello")
        _text, _summary, ok, _error, data = asyncio.run(
            run_analyze_image({"path": "/workspace/gen/notes.txt"}, scope)
        )
        assert ok is False and data is None

        # 跨会话不可读当前会话工作区文件
        other_scope = SimpleNamespace(owner_key=owner, conversation_id=str(uuid4()))
        _text, _summary, ok, _error, _data = asyncio.run(
            run_analyze_image({"path": "/workspace/gen/frame.png"}, other_scope)
        )
        assert ok is False

        # 路径穿越与非图片/符号链接均拒绝
        _text, _summary, ok, _error, _data = asyncio.run(
            run_analyze_image({"path": "/workspace/../gen/frame.png"}, scope)
        )
        assert ok is False
        outside = Path(settings.data_dir) / "outside.png"
        outside.write_bytes(b"outside")
        link = workspace.workspace_dir(conv_id) / "gen" / "link.png"
        link.symlink_to(outside)
        _text, _summary, ok, _error, _data = asyncio.run(
            run_analyze_image({"path": "/workspace/gen/link.png"}, scope)
        )
        assert ok is False
    finally:
        _cleanup(uid, owner, conv_id)


def test_parse_image_falls_back_to_vision_on_low_confidence(monkeypatch):
    from PIL import Image

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "sample.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 20), "white").save(tmp)
    monkeypatch.setattr(settings, "ocr_enabled", True)
    monkeypatch.setattr(settings, "deepseek_ocr_enabled", False)
    monkeypatch.setattr(settings, "vision_enabled", True)
    monkeypatch.setattr(settings, "vision_api_key", "test-key")
    monkeypatch.setattr(settings, "ocr_min_confidence", 0.82)
    monkeypatch.setattr(
        analyzer, "_local_ocr", lambda _path: {"text": "模糊", "confidence": 0.4, "blocks": []}
    )
    monkeypatch.setattr(analyzer, "analyze_with_vision", lambda _path, _q=None: "视觉摘要")
    result = analyzer.parse_attachment_file(tmp, "sample.png", "image/png")
    assert result["parse_source"] == "qwen_vision"
    assert result["vision_summary"] == "视觉摘要"
    assert result["meta_json"]["vision_used"] is True

    monkeypatch.setattr(
        analyzer, "_local_ocr", lambda _path: {"text": "清晰文字", "confidence": 0.95, "blocks": []}
    )

    def fail_vision(*_a, **_k):
        raise AssertionError("高置信度不应调用视觉模型")

    monkeypatch.setattr(analyzer, "analyze_with_vision", fail_vision)
    result = analyzer.parse_attachment_file(tmp, "sample.png", "image/png")
    assert result["parse_source"] == "rapidocr"
    assert result["extracted_text"] == "清晰文字"


def test_parse_image_uses_deepseek_ocr_fallback_on_low_confidence(monkeypatch):
    from PIL import Image

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "ds-fallback.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 20), "white").save(tmp)
    monkeypatch.setattr(settings, "ocr_enabled", True)
    monkeypatch.setattr(settings, "ocr_min_confidence", 0.82)
    monkeypatch.setattr(
        analyzer, "_local_ocr", lambda _path: {"text": "模糊", "confidence": 0.4, "blocks": []}
    )
    monkeypatch.setattr(analyzer, "deepseek_ocr_enabled", lambda: True)
    monkeypatch.setattr(
        analyzer,
        "recognize_with_deepseek_ocr",
        lambda *_a, **_k: {
            "text": "清晰文字",
            "page_count": 1,
            "usage": {"input_tokens": 10, "output_tokens": 5},
            "duration_ms": 123,
        },
    )

    def fail_vision(*_a, **_k):
        raise AssertionError("DeepSeek OCR 成功后不应再调用视觉模型")

    monkeypatch.setattr(analyzer, "analyze_with_vision", fail_vision)
    result = analyzer.parse_attachment_file(tmp, "ds-fallback.png", "image/png")
    assert result["parse_source"] == "deepseek_ocr"
    assert result["extracted_text"] == "清晰文字"
    assert result["vision_summary"] is None
    meta = result["meta_json"]
    assert meta["deepseek_ocr_used"] is True
    assert meta["deepseek_ocr_ms"] == 123
    assert meta["deepseek_ocr_pages"] == 1
    assert meta["deepseek_ocr_usage"]["input_tokens"] == 10


def test_parse_image_skips_deepseek_ocr_when_local_has_no_text(monkeypatch):
    from PIL import Image

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "sprite.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 20), "white").save(tmp)
    monkeypatch.setattr(settings, "ocr_enabled", True)
    monkeypatch.setattr(settings, "vision_enabled", True)
    monkeypatch.setattr(settings, "vision_api_key", "test-key")
    monkeypatch.setattr(
        analyzer, "_local_ocr", lambda _path: {"text": "", "confidence": 0.0, "blocks": []}
    )
    monkeypatch.setattr(analyzer, "deepseek_ocr_enabled", lambda: True)

    def fail_deepseek(*_a, **_k):
        raise AssertionError("本地无文字时不应调用 DeepSeek OCR")

    monkeypatch.setattr(analyzer, "recognize_with_deepseek_ocr", fail_deepseek)
    monkeypatch.setattr(analyzer, "analyze_with_vision", lambda _path, _q=None: "视觉摘要")
    result = analyzer.parse_attachment_file(tmp, "sprite.png", "image/png")
    assert result["parse_source"] == "qwen_vision"
    assert result["vision_summary"] == "视觉摘要"
    assert "deepseek_ocr_error" not in result["meta_json"]


def test_deepseek_ocr_failure_falls_back_to_vision(monkeypatch):
    from PIL import Image

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "ds-fail.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 20), "white").save(tmp)
    monkeypatch.setattr(settings, "ocr_enabled", True)
    monkeypatch.setattr(settings, "vision_enabled", True)
    monkeypatch.setattr(settings, "vision_api_key", "test-key")
    monkeypatch.setattr(settings, "ocr_min_confidence", 0.82)
    monkeypatch.setattr(
        analyzer, "_local_ocr", lambda _path: {"text": "模糊", "confidence": 0.4, "blocks": []}
    )
    monkeypatch.setattr(analyzer, "deepseek_ocr_enabled", lambda: True)

    def fail_deepseek(*_a, **_k):
        raise analyzer.DeepSeekOcrError("请求超时")

    monkeypatch.setattr(analyzer, "recognize_with_deepseek_ocr", fail_deepseek)
    monkeypatch.setattr(analyzer, "analyze_with_vision", lambda _path, _q=None: "视觉摘要")
    result = analyzer.parse_attachment_file(tmp, "ds-fail.png", "image/png")
    assert result["parse_source"] == "qwen_vision"
    assert result["vision_summary"] == "视觉摘要"
    assert "请求超时" in result["meta_json"]["deepseek_ocr_error"]


def test_analyze_image_tool_uses_deepseek_ocr_for_low_confidence_text(monkeypatch, tmp_path):
    from app.services.attachments import analyzer

    tmp = tmp_path / "tool.png"
    tmp.write_bytes(b"png")
    monkeypatch.setattr(settings, "ocr_enabled", True)
    monkeypatch.setattr(settings, "ocr_min_confidence", 0.82)
    monkeypatch.setattr(
        analyzer, "_local_ocr", lambda _path: {"text": "模糊", "confidence": 0.4, "blocks": []}
    )
    monkeypatch.setattr(analyzer, "deepseek_ocr_enabled", lambda: True)
    monkeypatch.setattr(
        analyzer,
        "recognize_with_deepseek_ocr",
        lambda *_a, **_k: {"text": "清晰文字", "page_count": 1, "usage": {}, "duration_ms": 5},
    )

    def fail_vision(*_a, **_k):
        raise AssertionError("DeepSeek OCR 成功后不应再调用视觉模型")

    monkeypatch.setattr(analyzer, "analyze_with_vision", fail_vision)
    assert analyzer.analyze_image_for_tool(tmp) == "清晰文字"


def test_deepseek_ocr_client_cleans_layout_markers(monkeypatch, tmp_path):
    from app.services.attachments import deepseek_ocr

    img = tmp_path / "pic.png"
    img.write_bytes(b"png")
    monkeypatch.setattr(settings, "deepseek_ocr_enabled", True)
    monkeypatch.setattr(settings, "api_key", "test-key")
    monkeypatch.setattr(settings, "base_url", "https://api.deepseek.com")
    monkeypatch.setattr(settings, "deepseek_ocr_timeout_s", 30.0)
    seen = {}

    class FakeResponse:
        status_code = 200
        text = ""

        def json(self):
            return {
                "object": "ocr.result",
                "page_count": 1,
                "pages": [{
                    "index": 0,
                    "text": "<｜ref｜>标题<｜/ref｜><｜box｜>[[52,40,948,96]]<｜/box｜>\n正文",
                    "finish_reason": "stop",
                }],
                "usage": {"input_tokens": 10, "output_tokens": 5},
            }

    class FakeClient:
        def __init__(self, **kwargs):
            seen["timeout"] = kwargs.get("timeout")

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def post(self, url, **kwargs):
            seen["url"] = url
            seen["data"] = kwargs.get("data")
            seen["files"] = kwargs.get("files")
            return FakeResponse()

    monkeypatch.setattr(deepseek_ocr.httpx, "Client", FakeClient)
    result = deepseek_ocr.recognize_with_deepseek_ocr(img, filename="pic.png", mime="image/png")
    assert result["text"] == "标题\n正文"
    assert result["page_count"] == 1
    assert result["usage"]["input_tokens"] == 10
    assert seen["url"] == "https://api.deepseek.com/v1/tools/ocr"
    assert seen["data"] == {"purpose": "text_recognition"}
    assert seen["timeout"] == 30.0
    assert seen["files"]["file"][0] == "pic.png"


def test_vision_empty_content_raises_instead_of_silent_blank(monkeypatch):
    from types import SimpleNamespace

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "vision.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(b"png")
    monkeypatch.setattr(settings, "vision_enabled", True)
    monkeypatch.setattr(settings, "vision_api_key", "test-key")

    class FakeClient:
        def __init__(self, **_kwargs):
            self.chat = SimpleNamespace(
                completions=SimpleNamespace(create=lambda **_kw: SimpleNamespace(
                    choices=[SimpleNamespace(message=SimpleNamespace(content=""))]
                ))
            )

    monkeypatch.setattr("openai.OpenAI", FakeClient)
    with pytest.raises(AttachmentParseError, match="未返回正文"):
        analyzer.analyze_with_vision(tmp)


def test_parse_image_records_ocr_error_and_vision_timing(monkeypatch):
    from PIL import Image

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "ocr-error.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (40, 20), "white").save(tmp)
    monkeypatch.setattr(settings, "ocr_enabled", True)
    monkeypatch.setattr(settings, "vision_enabled", True)
    monkeypatch.setattr(settings, "vision_api_key", "test-key")

    def broken_ocr(_path):
        raise AttachmentParseError("缺少 libxcb.so.1")

    monkeypatch.setattr(analyzer, "_local_ocr", broken_ocr)
    monkeypatch.setattr(analyzer, "analyze_with_vision", lambda _path, _q=None: "视觉摘要")
    result = analyzer.parse_attachment_file(tmp, "ocr-error.png", "image/png")
    assert result["parse_source"] == "qwen_vision"
    meta = result["meta_json"]
    assert meta["ocr_error"] == "缺少 libxcb.so.1"
    assert isinstance(meta["ocr_ms"], int)
    assert meta["vision_used"] is True
    assert meta["vision_model"] == settings.vision_model
    assert isinstance(meta["vision_ms"], int)


def test_vision_request_sends_openrouter_reasoning_effort(monkeypatch):
    from types import SimpleNamespace

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "reasoning.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(b"png")
    monkeypatch.setattr(settings, "vision_enabled", True)
    monkeypatch.setattr(settings, "vision_api_key", "test-key")
    monkeypatch.setattr(settings, "vision_base_url", "https://openrouter.ai/api/v1")
    seen = {}

    class FakeCompletions:
        def create(self, **kwargs):
            seen.update(kwargs)
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="ok"))],
                usage=SimpleNamespace(completion_tokens=3),
            )

    class FakeClient:
        def __init__(self, **_kwargs):
            self.chat = SimpleNamespace(completions=FakeCompletions())

    monkeypatch.setattr("openai.OpenAI", FakeClient)
    monkeypatch.setattr(settings, "vision_reasoning_effort", "low")
    assert analyzer.analyze_with_vision(tmp) == "ok"
    assert seen["extra_body"] == {"reasoning": {"effort": "low"}}

    monkeypatch.setattr(settings, "vision_reasoning_effort", "off")
    assert analyzer.analyze_with_vision(tmp) == "ok"
    assert seen["extra_body"] == {"reasoning": {"enabled": False}}


def test_vision_retries_once_when_reasoning_consumes_length(monkeypatch):
    from types import SimpleNamespace

    from app.services.attachments import analyzer

    tmp = Path(settings.data_dir) / "retry.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(b"png")
    monkeypatch.setattr(settings, "vision_enabled", True)
    monkeypatch.setattr(settings, "vision_api_key", "test-key")
    monkeypatch.setattr(settings, "vision_max_tokens", 1000)
    budgets = []

    class FakeCompletions:
        def create(self, **kwargs):
            budgets.append(kwargs["max_tokens"])
            if len(budgets) == 1:
                return SimpleNamespace(choices=[SimpleNamespace(
                    finish_reason="length",
                    message=SimpleNamespace(content=""),
                )])
            return SimpleNamespace(choices=[SimpleNamespace(
                finish_reason="stop",
                message=SimpleNamespace(content="重试后的正文"),
            )])

    class FakeClient:
        def __init__(self, **_kwargs):
            self.chat = SimpleNamespace(completions=FakeCompletions())

    monkeypatch.setattr("openai.OpenAI", FakeClient)
    assert analyzer.analyze_with_vision(tmp) == "重试后的正文"
    assert budgets == [1000, 2000]


def test_history_returns_user_attachment_file_refs():
    uid, token = _user()
    owner = f"user:{uid}"
    conv_id = _conversation(owner)
    run_id = str(uuid4())
    try:
        row = create_attachment(owner, filename="resume.pdf", mime="application/pdf", data=b"%PDF-1.4")
        with SessionLocal() as db:
            db.add(Run(id=run_id, owner_key=owner, conversation_id=conv_id, turn_no=1, spec_json="{}"))
            db.add(Message(id=str(uuid4()), run_id=run_id, role="user", content="看看简历", seq=1))
            db.add(Message(id=str(uuid4()), run_id=run_id, role="assistant", content="好的", seq=2))
            db.commit()
        bind_attachments(owner, conv_id, run_id, [row.id])
        history = load_conversation_messages(conv_id)
        user = next(item for item in history if item["role"] == "user")
        assert user["content"] == "看看简历"
        assert user["files"][0]["id"] == f"attachment:{row.id}"
        assert user["files"][0]["preview_kind"] == "pdf"

        from app.services.history.history_context import load_history

        loaded = load_history(owner, conv_id)
        assert any(
            msg.get("_kind") == "history_attachments" and "用户上传附件" in msg["content"]
            for msg in loaded
        )
    finally:
        _cleanup(uid, owner, conv_id)


def test_chat_binds_attachment_and_injects_context(monkeypatch):
    uid, token = _user()
    owner = f"user:{uid}"
    conv_id = _conversation(owner)
    client = _client(token)
    try:
        payload = _upload(client)
        aid = payload["attachment_id"]
        from app.services.attachments.store import finish_attachment_job

        finish_attachment_job(
            aid,
            parse_source="text",
            extracted_text="机密测试正文",
            vision_summary=None,
            meta_json={},
        )
        seen: dict = {}

        from contextlib import asynccontextmanager

        class _Pump:
            def cancelled(self) -> bool:
                return False

            def exception(self):
                return None

        class _Queue:
            def __init__(self):
                self.items = [
                    {"type": "token", "data": {"delta": "已阅读"}},
                    {"type": "done", "data": {"run_id": "r"}},
                    None,
                ]

            async def get(self):
                return self.items.pop(0)

        @asynccontextmanager
        async def fake_events(runtime, **kwargs):
            seen.update(kwargs)
            yield _Queue(), _Pump()

        monkeypatch.setattr(chat_api, "cancellable_events", fake_events)
        res = client.post(
            "/api/chat",
            json={"message": "总结附件", "conversation_id": conv_id, "attachment_ids": [aid]},
        )
        assert res.status_code == 200, res.text
        assert "event: token" in res.text
        assert "机密测试正文" in seen.get("attachment_text", "")
        bound = get_attachment(owner, aid)
        assert bound.conversation_id == conv_id
        assert bound.run_id == seen.get("run_id")
    finally:
        _cleanup(uid, owner, conv_id)
