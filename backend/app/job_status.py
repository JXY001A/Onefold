"""任务队列的状态词表：memory_jobs / document_jobs。

与 run_status.py 同款 str 混入：与库中已存值逐一相等，
写库边界统一转 .value（str(member) 会得到成员名，不能直接拼接）。
stage 只标记任务走到哪个环节，不是状态机。
"""

from enum import Enum


class MemoryJobStatus(str, Enum):
    """memory_jobs.status：pending → running → done / failed（失败可退避回 pending）。"""

    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class DocumentJobStatus(str, Enum):
    """document_jobs.status：pending → running → done / failed（失败可退避回 pending）。"""

    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class DocumentJobStage(str, Enum):
    """document_jobs.stage：标记任务在哪个环节，供排查卡点。"""

    UPLOAD = "upload"
    PUBLISH = "publish"
    RETRY = "retry"
    PARSE = "parse"
    KNOWLEDGE = "knowledge"
    DONE = "done"
