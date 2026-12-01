"""任务指纹：同一问题的两次 Run 用同一个哈希比较。

口径刻意不含 conversation_id、历史、时间与模型：这些正是 Diff 要观察的变量。
"""

import hashlib
import re
import unicodedata

CHAT_TASK_SET_VERSION = "chat-v1"
_WHITESPACE = re.compile(r"\s+")


def normalize_question(text: str) -> str:
    """统一全角/兼容字符并折叠空白；保留大小写，避免把不同问题误合并。"""
    normalized = unicodedata.normalize("NFKC", text or "")
    return _WHITESPACE.sub(" ", normalized).strip()


def task_hash(question: str, task_set_version: str = CHAT_TASK_SET_VERSION) -> str:
    """返回 64 位十六进制 sha256；同问题 + 同任务集版本结果稳定。"""
    payload = f"{normalize_question(question)}\n{task_set_version}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()
