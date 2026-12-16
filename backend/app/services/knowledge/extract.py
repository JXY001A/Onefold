"""从 Markdown / HTML 内容抽取可索引文本块（仅使用标准库解析 HTML）。"""

from __future__ import annotations

from html.parser import HTMLParser
import re

from ...rag.parse import ParsedBlock, _markdown_blocks

_EXTERNAL = re.compile(r"https?://[^\s)\"'>]+", re.I)
_SKIP = {"script", "style", "noscript", "svg", "canvas", "template", "head"}
_BLOCKS = {"p", "li", "td", "th", "caption", "figcaption", "blockquote", "pre"}
_HEADINGS = {"h1", "h2", "h3", "h4"}
_VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


def markdown_blocks(content: str) -> list[ParsedBlock]:
    return _markdown_blocks(content or "")


class _BlockParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[ParsedBlock] = []
        self.title = ""
        self.description = ""
        self.first_p = ""
        self.heading_stack: list[str] = []
        self._skip_depth = 0
        self._capture: str | None = None
        self._capture_tag = ""
        self._capture_parts: list[str] = []
        self._in_title = False
        self._title_parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        attrs = dict(attrs)
        if tag == "meta" and (attrs.get("name") or "").lower() == "description":
            self.description = " ".join((attrs.get("content") or "").split())[:500]
            return
        if tag in _SKIP:
            if tag != "head":
                self._skip_depth += 1
            elif tag == "head":
                pass
            return
        if tag == "title":
            self._in_title = True
            return
        if self._skip_depth:
            return
        if tag in _HEADINGS or tag in _BLOCKS:
            self._capture = tag
            self._capture_tag = tag
            self._capture_parts = []
        elif tag == "br" and self._capture is not None:
            self._capture_parts.append(" ")

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in _SKIP:
            if tag != "head" and self._skip_depth:
                self._skip_depth -= 1
            return
        if tag == "title":
            self._in_title = False
            self.title = " ".join("".join(self._title_parts).split())[:255]
            return
        if self._skip_depth or self._capture is None or tag != self._capture_tag:
            return
        text = " ".join("".join(self._capture_parts).split())
        self._capture = None
        self._capture_tag = ""
        self._capture_parts = []
        if not text:
            return
        if tag in _HEADINGS:
            level = int(tag[1])
            self.heading_stack[level - 1 :] = [text[:120]]
        else:
            if tag == "p" and not self.first_p:
                self.first_p = text[:300]
            self.blocks.append(ParsedBlock(text, heading_path=" / ".join(x for x in self.heading_stack if x)))

    def handle_data(self, data):
        if self._in_title:
            self._title_parts.append(data)
            return
        if self._skip_depth:
            return
        if self._capture is not None:
            self._capture_parts.append(data)


def _parse_html(html: str) -> _BlockParser:
    parser = _BlockParser()
    try:
        parser.feed(html or "")
        parser.close()
    except Exception:
        # 容错：浏览器之外的坏 HTML 仍尽量保留可读文本
        pass
    return parser


def html_blocks(html: str) -> list[ParsedBlock]:
    parser = _parse_html(html)
    blocks = parser.blocks[:800]
    if not blocks:
        text = " ".join(re.sub(r"<[^>]+>", " ", html or "").split())
        if text:
            blocks.append(ParsedBlock(text[:8000]))
    return blocks


def extract_title(html: str, fallback: str = "未命名页面") -> str:
    parser = _parse_html(html)
    # 优先 h1，其次 <title>
    first_h1 = None
    # blocks 只保存非标题文本，标题栈里保留了最近标题；重新轻量扫描 h1
    match = re.search(r"<h1[^>]*>(.*?)</h1>", html or "", re.I | re.S)
    if match:
        first_h1 = " ".join(re.sub(r"<[^>]+>", " ", match.group(1)).split())
    return (first_h1 or parser.title or fallback)[:255]


def extract_summary(html: str) -> str:
    parser = _parse_html(html)
    return (parser.description or parser.first_p or "")[:500]


def markdown_title(content: str, fallback: str = "未命名页面") -> str:
    for line in (content or "").splitlines():
        m = re.match(r"^\s*#\s+(.+?)\s*$", line)
        if m:
            return m.group(1).strip()[:255]
    return fallback[:255]


def markdown_summary(content: str) -> str:
    for line in (content or "").splitlines():
        text = line.strip()
        if text and not text.startswith("#") and not text.startswith("```"):
            return re.sub(r"[*_`>#-]", "", text).strip()[:300]
    return ""


def external_link_count(text: str) -> int:
    return len(set(_EXTERNAL.findall(text or "")))
