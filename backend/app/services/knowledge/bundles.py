"""HTML 知识页资源包：版本隔离存储、校验与读取。"""

from __future__ import annotations

from hashlib import sha256
import base64
import mimetypes
from pathlib import Path, PurePosixPath
import posixpath
import re
from urllib.parse import unquote
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...config import settings
from ...models import KnowledgeBundle, KnowledgeBundleFile, now
from .errors import KnowledgeError, KnowledgeNotFound

MAX_BUNDLE_FILES = 1000
MAX_BUNDLE_BYTES = 100 * 1024 * 1024


def _bundle_root(bundle_id: str) -> Path:
    return settings.data_dir / "knowledge" / "bundles" / bundle_id


def safe_rel_path(path: str) -> str:
    raw = (path or "").replace("\\", "/").lstrip("/")
    parsed = PurePosixPath(raw)
    if not raw or ".." in parsed.parts or "\x00" in raw:
        raise KnowledgeError("非法资源路径")
    return parsed.as_posix()


def save_bundle(
    db: Session,
    owner_key: str,
    files: dict[str, bytes],
    *,
    root_entry: str | None = None,
) -> KnowledgeBundle:
    if len(files) > MAX_BUNDLE_FILES:
        raise KnowledgeError("专题包文件数量超过限制")
    total = sum(len(v or b"") for v in files.values())
    if total > MAX_BUNDLE_BYTES:
        raise KnowledgeError("专题包总大小超过限制")
    bundle_id = str(uuid4())
    root = _bundle_root(bundle_id)
    bundle = KnowledgeBundle(
        id=bundle_id, owner_key=owner_key, root_entry=root_entry, created_at=now()
    )
    db.add(bundle)
    db.flush()
    root.mkdir(parents=True, exist_ok=True)
    try:
        for rel, data in files.items():
            rel_safe = safe_rel_path(rel)
            dest = root / rel_safe
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            mime = mimetypes.guess_type(rel_safe)[0] or "application/octet-stream"
            db.add(
                KnowledgeBundleFile(
                    id=str(uuid4()),
                    bundle_id=bundle_id,
                    path=rel_safe,
                    mime=mime,
                    size=len(data),
                    sha256=sha256(data).hexdigest(),
                    storage_key=rel_safe,
                    created_at=now(),
                )
            )
        db.commit()
        db.refresh(bundle)
        return bundle
    except Exception:
        db.rollback()
        raise


def find_bundle_file(db: Session, bundle_id: str, rel_path: str) -> tuple[Path, str]:
    rel = safe_rel_path(rel_path)
    row = db.execute(
        select(KnowledgeBundleFile).where(
            KnowledgeBundleFile.bundle_id == bundle_id,
            KnowledgeBundleFile.path == rel,
        )
    ).scalar_one_or_none()
    if row is None:
        raise KnowledgeNotFound("资源不存在")
    path = _bundle_root(bundle_id) / row.storage_key
    if path.is_symlink() or not path.is_file():
        raise KnowledgeNotFound("资源文件不存在")
    return path, row.mime


def bundle_text(db: Session, bundle_id: str, entry_path: str) -> str:
    path, _ = find_bundle_file(db, bundle_id, entry_path)
    return path.read_text(encoding="utf-8", errors="replace")


def load_bundle_files(db: Session, bundle_id: str) -> dict[str, bytes]:
    rows = db.execute(
        select(KnowledgeBundleFile).where(KnowledgeBundleFile.bundle_id == bundle_id)
    ).scalars().all()
    files: dict[str, bytes] = {}
    for row in rows:
        path = _bundle_root(bundle_id) / row.storage_key
        if path.is_symlink() or not path.is_file():
            raise KnowledgeNotFound("资源文件不存在")
        files[row.path] = path.read_bytes()
    return files


_SCRIPT_RE = re.compile(r"<script\b([^>]*)>\s*</script>", re.I | re.S)
_LINK_RE = re.compile(r"<link\b([^>]*)>", re.I | re.S)
_IMG_RE = re.compile(r"<img\b([^>]*)>", re.I | re.S)
_CSS_URL_RE = re.compile(r"url\(\s*([\"']?)([^)'\"]+)\1\s*\)", re.I)
_ATTR_RE = re.compile(r"""([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""")


def _attr(attrs: str, name: str) -> str | None:
    for match in _ATTR_RE.finditer(attrs or ""):
        if match.group(1).lower() == name:
            return match.group(2) if match.group(2) is not None else (match.group(3) if match.group(3) is not None else match.group(4))
    return None


def _strip_attrs(attrs: str, names: set[str]) -> str:
    def repl(match):
        if match.group(1).lower() in names:
            return ""
        return match.group(0)
    return _ATTR_RE.sub(repl, attrs or "").strip()


def _local_bundle_path(base_file: str, ref: str) -> str | None:
    raw = (ref or "").strip()
    if not raw or raw.startswith(("#", "data:", "blob:", "javascript:", "mailto:", "http://", "https://", "//")):
        return None
    raw = raw.split("#", 1)[0].split("?", 1)[0]
    if not raw:
        return None
    raw = unquote(raw).replace("\\", "/")
    if raw.startswith("/"):
        return None
    base_dir = PurePosixPath(base_file).parent
    resolved = posixpath.normpath(str(base_dir / raw))
    if resolved.startswith("../") or resolved == "..":
        return None
    return resolved.lstrip("./")


def _data_uri(rel_path: str, data: bytes) -> str:
    mime = mimetypes.guess_type(rel_path)[0] or "application/octet-stream"
    return f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"


def _inline_css_urls(css: str, css_path: str, files: dict[str, bytes]) -> str:
    def repl(match):
        ref = match.group(2).strip()
        target = _local_bundle_path(css_path, ref)
        if target and target in files:
            return f"url({_data_uri(target, files[target])})"
        return match.group(0)
    return _CSS_URL_RE.sub(repl, css)


def render_html_with_inlined_assets(
    db: Session, bundle_id: str, entry_path: str, theme: str | None = None
) -> str:
    """把历史专题包里的本地 CSS/JS/图片内联进 HTML。

    沙箱 iframe 不带 Cookie 请求同源子资源，会导致多文件专题包丢样式/脚本；
    在输出入口 HTML 时统一内联，既保证旧导入页面可读，也让预览不依赖额外请求。
    """
    files = load_bundle_files(db, bundle_id)
    rel = safe_rel_path(entry_path)
    if rel not in files:
        raise KnowledgeNotFound("HTML 入口文件不存在")
    html = files[rel].decode("utf-8", errors="replace")

    def link_repl(match):
        attrs = match.group(1)
        href = _attr(attrs, "href")
        target = _local_bundle_path(rel, href) if href else None
        if not target or target not in files:
            return match.group(0)
        css = files[target].decode("utf-8", errors="replace")
        css = _inline_css_urls(css, target, files).replace("</style", "<\\/style")
        media = _attr(attrs, "media")
        return f'<style data-source="{href}"' + (f' media="{media}"' if media else "") + f">\n{css}\n</style>"

    def script_repl(match):
        attrs = match.group(1)
        src = _attr(attrs, "src")
        target = _local_bundle_path(rel, src) if src else None
        if not target or target not in files:
            return match.group(0)
        js = files[target].decode("utf-8", errors="replace").replace("</script", "<\\/script")
        cleaned = _strip_attrs(attrs, {"src", "integrity", "crossorigin", "defer", "async"})
        return f"<script{(' ' + cleaned) if cleaned else ''}>\n{js}\n</script>"

    def img_repl(match):
        attrs = match.group(1)
        src = _attr(attrs, "src")
        target = _local_bundle_path(rel, src) if src else None
        if not target or target not in files:
            return match.group(0)
        return "<img" + attrs.replace(src, _data_uri(target, files[target]), 1) + ">"

    html = _LINK_RE.sub(link_repl, html)
    html = _SCRIPT_RE.sub(script_repl, html)
    html = _IMG_RE.sub(img_repl, html)
    # 预览主题自动跟随应用：不需要页内切换按钮，服务端直接改写根节点 data-theme
    selected_theme = "dark" if theme == "dark" else "light"
    def set_theme(match):
        attrs = re.sub(r"\sdata-theme=[\"'][^\"']*[\"']", "", match.group(1))
        return f'<html{attrs} data-theme="{selected_theme}">'
    if re.search(r"<html\b[^>]*>", html, re.I):
        html = re.sub(r"<html\b([^>]*)>", set_theme, html, count=1, flags=re.I)
    else:
        html = f'<html lang="zh-CN" data-theme="{selected_theme}">' + html

    head_styles = []
    if 'id="knowledge-preview-fit"' not in html:
        # 知识库预览以内容为主：收窄页面自身两侧留白，避免 iframe 内出现大面积空白
        head_styles.append(
            '<style id="knowledge-preview-fit">\n'
            '.wrap { max-width: none !important; padding-left: 12px !important; padding-right: 12px !important; }\n'
            '.layout { max-width: none !important; }\n'
            '</style>\n'
        )
    if 'id="knowledge-theme-sync"' not in html:
        # 为没有暗色变量的旧页面提供兜底；有主题变量的页面继续使用自身 [data-theme] 样式
        bg = "#0f1216" if selected_theme == "dark" else "#f7f9fc"
        fg = "#e7ebf0" if selected_theme == "dark" else "#293244"
        head_styles.append(
            '<style id="knowledge-theme-sync">\n'
            f'html[data-theme="{selected_theme}"] {{ color-scheme: {selected_theme}; background: {bg}; }}\n'
            f'html[data-theme="{selected_theme}"] body {{ background-color: var(--bg, {bg}); color: var(--fg, {fg}); }}\n'
            '</style>\n'
        )
    if head_styles and '</head>' in html:
        html = html.replace('</head>', ''.join(head_styles) + '</head>', 1)
    # 运行在沙箱 iframe 内，父页面通过 postMessage 定位到搜索命中的章节
    if 'id="knowledge-scroll-bridge"' not in html:
        bridge = (
            '<script id="knowledge-scroll-bridge">'
            'window.addEventListener("message", function (event) {'
            '  var data = event && event.data;'
            '  if (!data || data.type !== "knowledge-scroll" || !data.anchor) return;'
            '  var parts = String(data.anchor).split(" / ");'
            '  var target = (parts[parts.length - 1] || "").trim().toLowerCase();'
            '  if (!target) return;'
            '  var headings = document.querySelectorAll("h1,h2,h3,h4,h5,h6");'
            '  for (var i = 0; i < headings.length; i++) {'
            '    if ((headings[i].textContent || "").trim().toLowerCase().indexOf(target) !== -1) {'
            '      headings[i].scrollIntoView({ behavior: "smooth", block: "start" }); return;'
            '    }'
            '  }'
            '  var nodes = document.querySelectorAll("[id]");'
            '  for (var j = 0; j < nodes.length; j++) {'
            '    if ((nodes[j].id || "").toLowerCase().indexOf(target) !== -1) {'
            '      nodes[j].scrollIntoView({ behavior: "smooth", block: "start" }); return;'
            '    }'
            '  }'
            '});'
            '</script>'
        )
        if '</body>' in html:
            html = html.replace('</body>', bridge + '</body>', 1)
        else:
            html += bridge
    return html
