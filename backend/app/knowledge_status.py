"""个人知识库状态与约束常量。"""

from __future__ import annotations

from enum import Enum

MAX_CATEGORY_DEPTH = 2


class PageStatus(str, Enum):
    INBOX = "inbox"
    DRAFT = "draft"
    PUBLISHED = "published"
    ARCHIVED = "archived"


class VersionStatus(str, Enum):
    PENDING = "pending"
    PUBLISHED = "published"
    SUPERSEDED = "superseded"
    DISCARDED = "discarded"


class PageFormat(str, Enum):
    MARKDOWN = "markdown"
    HTML = "html"


class Visibility(str, Enum):
    PRIVATE = "private"
    PUBLIC = "public"


class CreatorType(str, Enum):
    USER = "user"
    AGENT = "agent"
    IMPORT = "import"
    ADMIN = "admin"


class ImportStatus(str, Enum):
    PARSING = "parsing"
    PREVIEW_READY = "preview_ready"
    IMPORTED = "imported"
    FAILED = "failed"


class KnowledgeSyncStatus(str, Enum):
    PENDING = "pending"
    READY = "ready"
    FAILED = "failed"
    SKIPPED = "skipped"
