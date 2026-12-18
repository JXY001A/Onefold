"""一轮对话结束后的收尾：落库、标记状态、投递记忆任务、调度历史压缩。

抽成独立模块的原因：这些动作都是「聊天已经结束之后」的旁路工作，
失败不能影响已经返回给用户的内容，因此统一包在容错里。
"""

import logging
import re

from ...config import settings
from ...roles import Role
from ...run_status import RunStatus
from ..history import finish_run, save_transcript
from ..history.history_compaction import schedule_compaction
from ..memory import advance_memory_cursor, enqueue_memory_job, memory_enabled_for
from ..skills import advance as advance_skill_cursor
from ..infra.quota import rounds_used
from ..infra.trace_store import save_trace
from .context_store import save_context_snapshots

logger = logging.getLogger(__name__)

# 用户在这句话里明确要求记住，给提取任务更高优先级
_EXPLICIT_MEMORY = re.compile(r"记住|记一下|别忘|以后都|remember", re.IGNORECASE)


def finalize_run(
    *,
    run_id: str | None,
    status: str,
    owner_key: str,
    user_id: str | None,
    role: str,
    conversation_id: str | None,
    message: str,
    transcript: list[dict] | None = None,
    citations: list[dict] | None = None,
    trace_steps: list | None = None,
    context_steps: list[dict] | None = None,
    usage: dict | None = None,
    plan=None,
    error: str | None = None,
    memory_delta_seq: int = 0,
    skill_changes_seq: int = 0,
) -> None:
    """把本轮结果落库并触发后续任务；任何一步失败都只记日志。

    transcript 为 None 或空（还没进 runtime 就失败/取消）时，
    至少把用户问题留下，下一轮照样能回放。
    """
    if not run_id:
        return

    saved = list(transcript or [])
    if not saved:
        saved = [{"role": "user", "content": message}]
    if plan is not None:
        plan.finalize(status)
    save_transcript(run_id, saved, citations=citations)
    finish_run(run_id, status, error=error, usage=usage, plan=plan)
    try:
        save_trace(run_id, trace_steps)
    except Exception:
        logger.exception("save trace failed: run=%s", run_id)
    try:
        save_context_snapshots(run_id, context_steps)
    except Exception:
        logger.exception("save context snapshots failed: run=%s", run_id)

    # 每轮结束只清理程序运行期垃圾，不触碰用户工作文件与知识页源码临时副本
    if conversation_id:
        try:
            from ..sandbox import workspace

            workspace.cleanup_turn_scratch(owner_key, conversation_id)
        except Exception:
            logger.exception("cleanup workspace scratch failed: conversation=%s", conversation_id)

    if status != RunStatus.DONE or not conversation_id:
        return

    if memory_delta_seq:
        try:
            advance_memory_cursor(conversation_id, owner_key, memory_delta_seq)
        except Exception:
            logger.exception("advance memory cursor failed: run=%s", run_id)

    if skill_changes_seq:
        try:
            advance_skill_cursor(conversation_id, owner_key, skill_changes_seq)
        except Exception:
            logger.exception("advance skill cursor failed: run=%s", run_id)

    # 记忆提取只登记任务，绝不阻塞本轮回答；失败也不影响聊天。
    # 所有登录角色（Role 枚举中的 member/admin/superadmin）都登记；
    # 访客需达到最低轮次才提取。
    guest_ready = role == Role.GUEST and rounds_used(owner_key) >= settings.guest_memory_min_rounds
    if role != Role.GUEST or guest_ready:
        try:
            if memory_enabled_for(owner_key):
                enqueue_memory_job(
                    owner_key=owner_key,
                    run_id=run_id,
                    conversation_id=conversation_id,
                    priority=10 if _EXPLICIT_MEMORY.search(message) else 0,
                )
        except Exception:
            logger.exception("enqueue memory job failed: run=%s", run_id)

    schedule_compaction(conversation_id, owner_key)