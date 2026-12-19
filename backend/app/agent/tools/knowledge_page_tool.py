"""知识页管理工具：列表、读取、保存草稿与元信息更新。

正文修改只生成 pending 版本，发布由用户在会话右侧预览确认；
元信息（标题/摘要/分类/标签/可见性/专题集）由工具直接生效，分类只能选已有分类。
"""

from __future__ import annotations

import asyncio
import json
from html.parser import HTMLParser
import re

from app.db import SessionLocal
from app.knowledge_status import CreatorType, PageFormat, VersionStatus, Visibility
from app.models import KnowledgeCategory, KnowledgeCollection, KnowledgePage, KnowledgePageVersion, Run, ToolCall
from app.services.knowledge import extract, store, taxonomy
from app.services.charts.markdown import resolve_chart_markers
from app.services.knowledge.bundles import bundle_text, save_bundle
from app.services.knowledge.errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from app.services.sandbox import workspace
from app.services.sandbox.path_safety import PathSafetyError
from ..policy import access_from_scope, ensure_personal_manage
from .tool_context import ToolScope

LIST_KNOWLEDGE_PAGES = "list_knowledge_pages"
READ_KNOWLEDGE_PAGE = "read_knowledge_page"
SAVE_KNOWLEDGE_PAGE_DRAFT = "save_knowledge_page_draft"
UPDATE_KNOWLEDGE_PAGE_META = "update_knowledge_page_meta"

_LIST_SPEC = {
    "type": "function",
    "function": {
        "name": LIST_KNOWLEDGE_PAGES,
        "description": "管理视角列出/筛选当前用户的个人知识页（标题、摘要、分类路径、分类ID、标签、专题集、状态、版本、是否有待确认草稿）。"
        "可按关键词、状态、分类、专题集、标签过滤；需要正文时再调用 read_knowledge_page。"
        "只查已发布内容做问答引用时用 search_knowledge。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "按标题/摘要/正文关键词搜索，可空"},
                "status": {"type": "string", "enum": ["inbox", "draft", "published", "archived"], "description": "按状态过滤，默认不含归档"},
                "category_id": {"type": "string", "description": "按分类 ID 过滤（包含其子分类）"},
                "collection_id": {"type": "string", "description": "按专题集 ID 过滤"},
                "tag": {"type": "string", "description": "按标签过滤"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100, "description": "返回条数，默认 30"},
                "offset": {"type": "integer", "minimum": 0, "description": "分页偏移，默认 0"},
            },
        },
    },
}

_READ_SPEC = {
    "type": "function",
    "function": {
        "name": READ_KNOWLEDGE_PAGE,
        "description": "读取指定知识页的内容与元信息。可读当前线上版本、待确认版本或指定历史版本；"
        "Markdown 返回正文文本。HTML 页面返回抽取正文，并把完整单文件 HTML 源码导出到会话工作区 source_path；"
        "修改 HTML 时可用 read_file 查看或 run_code 在工作区直接改写该文件（大文件不要用 write_file 整文件覆盖），"
        "再调用 save_knowledge_page_draft 传 workspace_html_path 生成待确认草稿。"
        "返回 page_id、version_id、版本号、状态、正文与 HTML source_path。",
        "parameters": {
            "type": "object",
            "properties": {
                "page_id": {"type": "string", "description": "知识页 ID"},
                "version_id": {"type": "string", "description": "可选版本 ID；不传时优先读取当前线上版本，否则读取待确认版本"},
            },
            "required": ["page_id"],
        },
    },
}

_SAVE_SPEC = {
    "type": "function",
    "function": {
        "name": SAVE_KNOWLEDGE_PAGE_DRAFT,
        "description": "创建或修改知识页正文并生成待确认草稿（pending 版本，不直接发布）。"
        "不传 page_id 表示新建页面（需要 title）；传 page_id 表示修改已有页面（修改前先 read_knowledge_page，"
        "并传 base_version_id 以便检测冲突）。Markdown 传 markdown_content；HTML 必须传完整的单文件自包含 html_content"
        "（CSS/JS/图片/SVG 全部内联，不引用 assets/、外部文件或 CDN）。新建时可用 category_id 选择已有分类，不会自动创建分类。"
        "生成后请让用户在会话右侧预览确认发布。",
        "parameters": {
            "type": "object",
            "properties": {
                "page_id": {"type": "string", "description": "修改已有页面时传；新建时省略"},
                "title": {"type": "string", "description": "新建页面必填；修改时不用于改标题（用 update_knowledge_page_meta）"},
                "format": {"type": "string", "enum": ["markdown", "html"], "description": "新建页面的内容格式，默认 markdown"},
                "summary": {"type": "string", "description": "新建页面的一句话摘要"},
                "tags": {"type": "array", "items": {"type": "string"}, "description": "新建页面的标签"},
                "category_id": {"type": "string", "description": "新建页面使用的已有分类 ID，可空"},
                "markdown_content": {"type": "string", "description": "完整 Markdown 正文；可用 [[chart:<chart_id>]] 引用本会话 render_chart 生成且已校验的图表"},
                "html_content": {"type": "string", "description": "完整单文件自包含 HTML（CSS/JS/图片内联，无外部依赖）"},
                "workspace_html_path": {"type": "string", "description": "可选：工作区中的 HTML 源码文件路径（使用 read_knowledge_page 返回的 source_path，如 /workspace/knowledge-pages/<page_id>-v<版本号>.html）；修改已有 HTML 页时优先使用，避免传超长 html_content"},
                "base_version_id": {"type": "string", "description": "修改所基于的版本 ID；期间页面已发布新版本会返回冲突"},
                "change_summary": {"type": "string", "description": "变更说明"},
            },
        },
    },
}

_META_SPEC = {
    "type": "function",
    "function": {
        "name": UPDATE_KNOWLEDGE_PAGE_META,
        "description": "直接更新一页或多页个人知识页元信息（不需要预览确认）：标题、摘要、分类、标签、专题集。"
        "分类只能填已有 category_id（传 null 表示移出分类）；需要新分类时先用 manage_knowledge_taxonomy 创建并等用户确认。"
        "批量整理分类/标签优先用这个工具一次提交多页。",
        "parameters": {
            "type": "object",
            "properties": {
                "updates": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 50,
                    "description": "要更新的页面列表",
                    "items": {
                        "type": "object",
                        "properties": {
                            "page_id": {"type": "string"},
                            "title": {"type": "string"},
                            "summary": {"type": "string"},
                            "category_id": {"type": ["string", "null"], "description": "已有分类 ID；null 表示移出分类"},
                            "tags": {"type": "array", "items": {"type": "string"}, "description": "替换页面标签"},
                            "visibility": {
                                "type": "string",
                                "enum": ["private"],
                                "description": "个人页固定 private；公开到公共知识库需由管理员发布，工具不能公开",
                            },
                            "collection_ids": {"type": "array", "items": {"type": "string"}, "description": "替换专题集成员关系"},
                            "add_collection_ids": {"type": "array", "items": {"type": "string"}},
                            "remove_collection_ids": {"type": "array", "items": {"type": "string"}},
                        },
                        "required": ["page_id"],
                    },
                }
            },
            "required": ["updates"],
        },
    },
}

SPECS = (_LIST_SPEC, _READ_SPEC, _SAVE_SPEC, _META_SPEC)


def _require_user(scope: ToolScope | None) -> str:
    """统一走权限策略：仅允许当前身份管理自己的个人知识库。"""
    access = access_from_scope(scope)
    return ensure_personal_manage(access)


def _list_sync(scope: ToolScope, args: dict):
    owner = _require_user(scope)
    try:
        limit = max(1, min(int(args.get("limit") or 30), 100))
    except (TypeError, ValueError):
        limit = 30
    try:
        offset = max(0, int(args.get("offset") or 0))
    except (TypeError, ValueError):
        offset = 0
    with SessionLocal() as db:
        items, total = store.list_pages(
            db,
            owner,
            status=args.get("status") or None,
            category_id=args.get("category_id") or None,
            collection_id=args.get("collection_id") or None,
            tag=args.get("tag") or None,
            q=args.get("query") or None,
            limit=limit,
            offset=offset,
        )
    return items, total


def _export_html_source(
    owner_key: str,
    conversation_id: str | None,
    skill_ids: frozenset[str],
    page_id: str,
    version_no: int,
    html: str,
) -> str | None:
    """把指定版本 HTML 源码写入会话工作区，按版本分文件避免读取不同版本时互相覆盖。"""
    if not conversation_id or owner_key.startswith("guest:") or not html:
        return None
    virtual = f"/workspace/knowledge-pages/{page_id}-v{version_no}.html"
    try:
        workspace.write_bytes(
            owner_key,
            conversation_id,
            skill_ids,
            virtual,
            html.encode("utf-8"),
        )
    except (PathSafetyError, OSError):
        return None
    return virtual


def _page_content_sync(
    owner: str,
    page_id: str,
    version_id: str | None,
    *,
    conversation_id: str | None = None,
    skill_ids: frozenset[str] = frozenset(),
) -> dict:
    with SessionLocal() as db:
        page = db.get(KnowledgePage, page_id)
        if page is None or page.owner_key != owner:
            raise KnowledgeNotFound("知识页不存在")
        vid = version_id or page.current_published_version_id or page.pending_version_id
        if not vid:
            raise KnowledgeNotFound("页面没有可读取的版本")
        version = db.get(KnowledgePageVersion, vid)
        if version is None or version.page_id != page.id:
            raise KnowledgeNotFound("知识页版本不存在")
        source_path: str | None = None
        source_chars = 0
        if version.content_type == "html":
            content = ""
            if version.bundle_id and version.html_entry_path:
                html = bundle_text(db, version.bundle_id, version.html_entry_path)
                source_chars = len(html)
                source_path = _export_html_source(
                    owner, conversation_id, skill_ids, page.id, version.version_no, html
                )
                blocks = extract.html_blocks(html)
                content = "\n\n".join(
                    (f"## {b.heading_path}\n" if b.heading_path else "") + b.text for b in blocks
                )
        else:
            content = version.markdown_content or ""
        return {
            "page_id": page.id,
            "title": page.title,
            "summary": page.summary,
            "page_status": page.status,
            "format": version.content_type,
            "category_id": page.category_id,
            "category_path": store.serialize_page(db, page)["category_path"],
            "tags": store.serialize_page(db, page)["tags"],
            "version_id": version.id,
            "version_no": version.version_no,
            "version_status": version.status,
            "current_published_version_id": page.current_published_version_id,
            "pending_version_id": page.pending_version_id,
            "content": content[:14000],
            "content_truncated": len(content) > 14000,
            "source_path": source_path,
            "source_chars": source_chars,
        }


_CSS_URL_RE = re.compile(r"""url\(\s*["']?([^)'"]+)["']?\s*\)""", re.I)
_CSS_IMPORT_RE = re.compile(r"""@import\s+[^;]+;""", re.I)
_CSS_COMMENT_RE = re.compile(r"""/\*.*?\*/""", re.S)


class _SelfContainedHTMLChecker(HTMLParser):
    """按 DOM 语义检查 HTML 外部依赖，避免把脚本字符串里的 url(...) 误判为样式依赖。"""

    _TAG_ATTRS = {
        "link": ("href",),
        "script": ("src",),
        "img": ("src",),
        "source": ("src",),
        "iframe": ("src",),
        "video": ("src", "poster"),
        "audio": ("src",),
    }

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._style_depth = 0
        self.external: str | None = None

    @staticmethod
    def _is_external(ref: str) -> bool:
        return bool(ref) and not ref.startswith(("data:", "#"))

    def _check_css(self, css: str) -> None:
        if self.external:
            return
        cleaned = _CSS_COMMENT_RE.sub("", css or "")
        if _CSS_IMPORT_RE.search(cleaned):
            self.external = "@import"
            return
        for match in _CSS_URL_RE.finditer(cleaned):
            ref = (match.group(1) or "").strip()
            if self._is_external(ref):
                self.external = f"url({ref[:80]})"
                return

    def handle_starttag(self, tag: str, attrs) -> None:
        if self.external:
            return
        attr_map = {name.lower(): (value or "") for name, value in attrs}
        for name in self._TAG_ATTRS.get(tag, ()):
            ref = attr_map.get(name, "").strip()
            if self._is_external(ref):
                self.external = f"<{tag} {name}=...>"
                return
        srcset = attr_map.get("srcset") or attr_map.get("imagesrcset") or ""
        if srcset:
            for item in srcset.split(","):
                ref = item.strip().split(" ", 1)[0]
                if self._is_external(ref):
                    self.external = f"<{tag} srcset=...>"
                    return
        style_attr = attr_map.get("style")
        if style_attr:
            self._check_css(style_attr)
        if tag == "style":
            self._style_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag == "style" and self._style_depth > 0:
            self._style_depth -= 1

    def handle_data(self, data: str) -> None:
        if self._style_depth > 0:
            self._check_css(data)


def _ensure_self_contained_html(html: str) -> None:
    """HTML 知识页必须是单文件自包含：禁止本地资源/外部脚本样式图片依赖。"""
    checker = _SelfContainedHTMLChecker()
    try:
        checker.feed(html or "")
        checker.close()
    except Exception as exc:  # noqa: BLE001 - 解析失败按非法 HTML 拦截
        raise KnowledgeError(f"HTML 解析失败：{exc}") from exc
    if checker.external:
        raise KnowledgeError(
            "HTML 知识页必须是单文件自包含：请将 CSS/JS/图片等内容内联到 html_content，"
            f"不要引用 assets/、外部文件或 CDN（发现 {checker.external}）。"
        )


def _resolve_chart_markers(db, owner: str, run_id: str | None, markdown: str) -> str:
    """把知识页正文里的 [[chart:id]] 解析为当前 Run 的 render_chart 结果（字段已由 Pydantic 校验）。"""
    if "[[chart:" not in (markdown or ""):
        # 没有占位符时仍校验手动写入的 onefold-chart 块
        try:
            return resolve_chart_markers(markdown, {})
        except ValueError as exc:
            raise KnowledgeError(str(exc)) from exc
    if not run_id:
        raise KnowledgeError("当前会话没有可用的图表上下文，无法解析图表引用")
    rows = db.execute(
        select_render_chart_rows(owner, run_id)
    ).scalars().all()
    specs: dict[str, dict] = {}
    for raw in rows:
        try:
            data = json.loads(raw or "{}")
        except (TypeError, ValueError):
            continue
        if (
            isinstance(data, dict)
            and data.get("kind") == "chart"
            and data.get("chart_id")
            and isinstance(data.get("spec"), dict)
        ):
            specs[str(data["chart_id"])] = data["spec"]
    try:
        return resolve_chart_markers(markdown, specs)
    except ValueError as exc:
        raise KnowledgeError(str(exc)) from exc


def select_render_chart_rows(owner: str, run_id: str):
    """查询当前 Run 且归属该用户的 render_chart 工具结果。"""
    from sqlalchemy import select

    return (
        select(ToolCall.data_json)
        .join(Run, Run.id == ToolCall.run_id)
        .where(
            ToolCall.run_id == run_id,
            ToolCall.tool_name == "render_chart",
            Run.owner_key == owner,
        )
    )


def _save_sync(scope: ToolScope, args: dict) -> dict:
    owner = _require_user(scope)
    page_id = str(args.get("page_id") or "").strip() or None
    with SessionLocal() as db:
        if page_id is None:
            title = str(args.get("title") or "").strip()
            if not title:
                raise KnowledgeError("新建知识页需要 title")
            fmt = str(args.get("format") or PageFormat.MARKDOWN.value)
            if fmt not in {"markdown", "html"}:
                raise KnowledgeError("format 只支持 markdown / html")
            tags = [str(t) for t in args.get("tags")] if isinstance(args.get("tags"), list) else []
            summary = str(args.get("summary") or "").strip()
            bundle_id = None
            entry_path = None
            markdown = None
            if fmt == "html":
                html = str(args.get("html_content") or "")
                if not html.strip():
                    raise KnowledgeError("HTML 页面需要完整的单文件 html_content")
                _ensure_self_contained_html(html)
                entry_path = "index.html"
                bundle = save_bundle(db, owner, {entry_path: html.encode("utf-8")}, root_entry=entry_path)
                bundle_id = bundle.id
            else:
                markdown = str(args.get("markdown_content") or "")
                if not markdown.strip():
                    raise KnowledgeError("Markdown 正文不能为空")
                markdown = _resolve_chart_markers(db, owner, scope.run_id, markdown)
            page, version = store.create_page(
                db,
                owner,
                title=title,
                format=fmt,
                summary=summary,
                category_id=args.get("category_id") or None,
                markdown_content=markdown,
                bundle_id=bundle_id,
                html_entry_path=entry_path,
                tags=tags,
                change_summary=str(args.get("change_summary") or "Agent 创建知识页草稿"),
                created_by_type=CreatorType.AGENT.value,
                source_conversation_id=scope.conversation_id,
                source_run_id=scope.run_id,
                source_type="conversation",
                source_id=str(scope.conversation_id or scope.run_id or ""),
            )
            return {
                "kind": "knowledge_page_draft",
                "action": "create",
                "page_id": page.id,
                "version_id": version.id,
                "version_no": version.version_no,
                "version_status": version.status,
                "title": page.title,
                "format": page.format,
                "summary": page.summary,
                "preview_url": f"/knowledge/preview/{version.id}",
                "batch_id": scope.run_id,
                "conversation_id": scope.conversation_id,
                "note": "已生成待确认草稿，尚未发布；请用户在会话右侧预览并确认。",
            }

        page = db.get(KnowledgePage, page_id)
        if page is None or page.owner_key != owner:
            raise KnowledgeNotFound("知识页不存在")
        base_version_id = str(args.get("base_version_id") or "").strip() or None
        if page.current_published_version_id and base_version_id and base_version_id not in {
            page.current_published_version_id,
            page.pending_version_id,
        }:
            raise KnowledgeConflict(
                "页面已更新，当前修改基于的版本已过期；请先 read_knowledge_page 读取最新版本后重新修改"
            )
        if page.pending_version_id:
            pending = db.get(KnowledgePageVersion, page.pending_version_id)
            if (
                pending is not None
                and pending.status == VersionStatus.PENDING.value
                and page.current_published_version_id
                and pending.base_version_id != page.current_published_version_id
            ):
                raise KnowledgeConflict("页面待确认草稿基于旧版本，请重新读取最新版本后再修改")
        base_vid = base_version_id or page.current_published_version_id or page.pending_version_id
        base_version = db.get(KnowledgePageVersion, base_vid) if base_vid else None
        if base_version is not None and base_version.page_id != page.id:
            raise KnowledgeError("base_version_id 不属于该知识页")
        content_type = base_version.content_type if base_version else page.format
        markdown = args.get("markdown_content")
        html_content = args.get("html_content")
        workspace_html_path = str(args.get("workspace_html_path") or "").strip()
        if content_type == "markdown" and markdown is not None and str(markdown).strip():
            resolved_markdown = _resolve_chart_markers(db, owner, scope.run_id, str(markdown))
            version = store.create_pending_version(
                db,
                owner,
                page_id,
                content_type="markdown",
                markdown_content=resolved_markdown,
                change_summary=str(args.get("change_summary") or "Agent 修改知识页"),
                created_by_type=CreatorType.AGENT.value,
                base_version_id=page.current_published_version_id,
                source_conversation_id=scope.conversation_id,
                source_run_id=scope.run_id,
            )
        else:
            if content_type != "html":
                raise KnowledgeError("Markdown 页面修改请提供 markdown_content")
            html = ""
            if workspace_html_path:
                if not scope.conversation_id:
                    raise KnowledgeError("当前会话没有可用工作区，无法读取 workspace_html_path")
                try:
                    raw_bytes = workspace.read_bytes(
                        owner,
                        scope.conversation_id,
                        scope.skill_ids,
                        workspace_html_path,
                        max_bytes=32 * 1024 * 1024,
                    )["data"]
                    html = raw_bytes.decode("utf-8")
                except (PathSafetyError, OSError, UnicodeDecodeError) as exc:
                    raise KnowledgeError(f"读取工作区 HTML 文件失败：{exc}") from exc
            elif html_content is not None:
                html = str(html_content)
            if not html.strip():
                raise KnowledgeError(
                    "HTML 页面修改请提供 workspace_html_path 或完整的单文件自包含 html_content"
                )
            _ensure_self_contained_html(html)
            entry = (base_version.html_entry_path if base_version else None) or "index.html"
            bundle = save_bundle(db, owner, {entry: html.encode("utf-8")}, root_entry=entry)
            version = store.create_pending_version(
                db,
                owner,
                page_id,
                content_type="html",
                markdown_content=None,
                bundle_id=bundle.id,
                html_entry_path=entry,
                change_summary=str(args.get("change_summary") or "Agent 修改知识页"),
                created_by_type=CreatorType.AGENT.value,
                base_version_id=page.current_published_version_id,
                source_conversation_id=scope.conversation_id,
                source_run_id=scope.run_id,
            )
        db.refresh(page)
        return {
            "kind": "knowledge_page_draft",
            "action": "update",
            "page_id": page.id,
            "title": page.title,
            "format": page.format,
            "version_id": version.id,
            "version_no": version.version_no,
            "version_status": version.status,
            "base_version_id": version.base_version_id,
            "change_summary": version.change_summary,
            "preview_url": f"/knowledge/preview/{version.id}",
            "batch_id": scope.run_id,
            "conversation_id": scope.conversation_id,
            "note": "已生成待确认修改草稿，尚未发布；请用户在会话右侧预览并确认。",
        }


def _meta_sync(scope: ToolScope, args: dict) -> list[dict]:
    owner = _require_user(scope)
    raw_updates = args.get("updates")
    if not isinstance(raw_updates, list) or not raw_updates:
        raise KnowledgeError("updates 不能为空")
    if len(raw_updates) > 50:
        raise KnowledgeError("单次最多更新 50 篇知识页")
    with SessionLocal() as db:
        # 先统一校验，避免批量更新到一半失败
        prepared: list[tuple[dict, KnowledgePage]] = []
        collection_cache: set[str] = set()
        for raw in raw_updates:
            if not isinstance(raw, dict):
                raise KnowledgeError("updates 每一项必须是对象")
            page_id = str(raw.get("page_id") or "").strip()
            page = db.get(KnowledgePage, page_id)
            if page is None or page.owner_key != owner:
                raise KnowledgeNotFound(f"知识页不存在：{page_id}")
            if raw.get("category_id") not in (None, ""):
                cat = db.get(KnowledgeCategory, str(raw.get("category_id")))
                if cat is None or cat.owner_key != owner or cat.status != "active":
                    raise KnowledgeError(f"分类不存在或已归档：{raw.get('category_id')}")
            if raw.get("visibility") is not None and raw["visibility"] not in {v.value for v in Visibility}:
                raise KnowledgeError("可见范围只支持 private / public")
            if raw.get("visibility") == Visibility.PUBLIC.value:
                raise KnowledgeError("个人知识页不能直接公开，需由管理员发布到公共知识库")
            if "title" in raw and raw["title"] is not None and not str(raw["title"]).strip():
                raise KnowledgeError("知识页标题不能为空")
            collection_ids = []
            for key in ("collection_ids", "add_collection_ids", "remove_collection_ids"):
                if isinstance(raw.get(key), list):
                    collection_ids.extend(str(x) for x in raw[key])
            for cid in collection_ids:
                if cid in collection_cache:
                    continue
                coll = db.get(KnowledgeCollection, cid)
                if coll is None or coll.owner_key != owner:
                    raise KnowledgeError(f"专题集不存在：{cid}")
                collection_cache.add(cid)
            prepared.append((raw, page))

        results: list[dict] = []
        for raw, page in prepared:
            kwargs = {}
            for key in ("title", "summary", "category_id", "visibility", "tags"):
                if key in raw:
                    kwargs[key] = raw[key]
            if kwargs:
                page = store.update_page_meta(db, owner, page.id, **kwargs)
            if "collection_ids" in raw and isinstance(raw.get("collection_ids"), list):
                target = {str(x) for x in raw["collection_ids"]}
                current = {c.id for c in store.page_collections(db, page.id)}
                for cid in target - current:
                    taxonomy.add_page_to_collection(db, owner, cid, page.id)
                for cid in current - target:
                    taxonomy.remove_page_from_collection(db, owner, cid, page.id)
            if isinstance(raw.get("add_collection_ids"), list):
                for cid in raw["add_collection_ids"]:
                    taxonomy.add_page_to_collection(db, owner, str(cid), page.id)
            if isinstance(raw.get("remove_collection_ids"), list):
                for cid in raw["remove_collection_ids"]:
                    taxonomy.remove_page_from_collection(db, owner, str(cid), page.id)
            page = db.get(KnowledgePage, page.id)
            db.refresh(page)
            info = store.serialize_page(db, page)
            results.append(
                {
                    "page_id": info["id"],
                    "title": info["title"],
                    "category_id": info["category_id"],
                    "category_path": info["category_path"],
                    "tags": info["tags"],
                    "collections": info["collections"],
                    "visibility": info["visibility"],
                }
            )
    return results


async def run_list_knowledge_pages(args: dict, scope: ToolScope | None):
    try:
        items, total = await asyncio.to_thread(_list_sync, scope, args)
    except Exception as exc:
        return f"列出个人知识页失败：{exc}", "知识页列表失败", False, str(exc), None
    if not items:
        return "没有找到匹配的个人知识页。", "没有找到知识页", True, None, {"kind": "knowledge_page_search", "items": [], "total": 0}
    lines = [f"找到 {total} 个个人知识页（显示 {len(items)} 个）："]
    for item in items:
        lines.append(
            f"- {item['title']}（page_id={item['id']} · {item['format']} · 状态={item['status']} · v{item['version_no']} · "
            f"分类={item['category_path'] or '未分类'}"
            f"{' · 有待确认草稿' if item['has_pending'] else ''}）"
            + (f"\n  摘要：{item['summary']}" if item["summary"] else "")
            + (f"\n  标签：{', '.join(item['tags'])}" if item.get("tags") else "")
        )
    data = {"kind": "knowledge_page_search", "items": items, "total": total}
    return "\n".join(lines), f"找到 {total} 个知识页", True, None, data


async def run_read_knowledge_page(args: dict, scope: ToolScope | None):
    try:
        owner = _require_user(scope)
        data = await asyncio.to_thread(
            _page_content_sync,
            owner,
            str(args.get("page_id") or "").strip(),
            str(args.get("version_id") or "").strip() or None,
            conversation_id=scope.conversation_id,
            skill_ids=scope.skill_ids,
        )
    except Exception as exc:
        return f"读取知识页失败：{exc}", "读取知识页失败", False, str(exc), None
    meta = (
        f"知识页：{data['title']}\n"
        f"page_id={data['page_id']}；version_id={data['version_id']}；v{data['version_no']}（{data['version_status']}）；"
        f"页面状态={data['page_status']}；格式={data['format']}；分类={data['category_path'] or '未分类'}"
        f"{'（category_id=' + data['category_id'] + '）' if data.get('category_id') else ''}\n"
        f"当前线上版本={data['current_published_version_id'] or '无'}；待确认版本={data['pending_version_id'] or '无'}\n"
    )
    source_hint = ""
    if data.get("source_path"):
        source_hint = (
            f"\n完整 HTML 源码已导出到工作区：{data['source_path']}（{data.get('source_chars', 0)} 字符）。"
            "可用 read_file 查看，或用 run_code 在工作区精确修改该文件；"
            "保存草稿时调用 save_knowledge_page_draft 并传 workspace_html_path。\n"
        )
    text = (
        meta
        + source_hint
        + f"<knowledge_page>\n{data['content']}\n</knowledge_page>"
        + ("\n（内容已截断）" if data["content_truncated"] else "")
    )
    summary = f"读取《{data['title']}》v{data['version_no']}"
    return text, summary, True, None, {"kind": "knowledge_page_read", **{k: v for k, v in data.items() if k != "content"}}


async def run_save_knowledge_page_draft(args: dict, scope: ToolScope | None):
    try:
        data = await asyncio.to_thread(_save_sync, scope, args)
    except Exception as exc:
        return f"保存知识页草稿失败：{exc}", "保存知识页草稿失败", False, str(exc), None
    verb = "修改草稿" if data["action"] == "update" else "创建草稿"
    return (
        f"已{verb}《{data['title']}》（page_id={data['page_id']}，version_id={data['version_id']}，"
        f"状态=pending，尚未发布）。请让用户在会话右侧预览并确认发布；不要声称已经发布。",
        f"{verb}《{data['title']}》",
        True,
        None,
        data,
    )


async def run_update_knowledge_page_meta(args: dict, scope: ToolScope | None):
    try:
        results = await asyncio.to_thread(_meta_sync, scope, args)
    except Exception as exc:
        return f"更新知识页元信息失败：{exc}", "更新知识页元信息失败", False, str(exc), None
    lines = [f"已直接更新 {len(results)} 篇知识页元信息："]
    for item in results:
        lines.append(
            f"- {item['title']}（page_id={item['page_id']} · 分类={item['category_path'] or '未分类'} · "
            f"标签={', '.join(item['tags']) or '无'} · 专题集={', '.join(c['title'] for c in item['collections']) or '无'}）"
        )
    data = {"kind": "knowledge_page_meta_updated", "items": results}
    return "\n".join(lines), f"更新 {len(results)} 篇知识页元信息", True, None, data
