"""提取证据：只把用户与助手说过的话交给提取器，工具输出不算事实。"""

import re

from sqlalchemy import select

from ...db import SessionLocal
from ...models import Message, Run

_ARTIFACT_PATH = re.compile(r"/(?:workspace|skills)/[^\s，。；)）]*", re.IGNORECASE)
_SKILL_WORD = re.compile(r"skill|技能", re.IGNORECASE)
_SKILL_TOKEN = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+")
_SKILL_REF = re.compile(
    r"github\.com|/skills/|SKILL\.md|[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", re.IGNORECASE
)
_SKILL_COMMAND = re.compile(
    r"安装|卸载|启用|停用|选用|切换|换用|按这个|就这个|装这个", re.IGNORECASE
)
_SKILL_MEMORY_ACTION = re.compile(
    r"选用|安装|卸载|启用|停用|切换|换用|配置|按这个|装这个", re.IGNORECASE
)
_PLATFORM_NOTE_MARKERS = (
    "[系统生成上下文｜不是用户输入]",
    "<system_context",
    "</system_context>",
    "<external_content",
    "</external_content>",
    "<document_content",
    "</document_content>",
    "[可用 Skill]",
    "[历史工具调用摘要]",
    "【用户上传附件】",
)
_PREFERENCE_MARKERS = re.compile(
    r"喜欢|不喜欢|偏好|偏爱|更喜欢|讨厌|不爱|平时|通常|向来|一直|以后|每次|总是|习惯|今后|记住|记一下|别忘"
)
_HABIT_MARKERS = re.compile(r"习惯|总是|一直|每次|平时|通常|向来|一贯")
# 高精度模式：来源消息必须出现对应类别的长期陈述线索，避免把当前任务参数当记忆
_PERSISTENT_CUE = re.compile(
    r"喜欢|不喜欢|偏好|偏爱|更喜欢|讨厌|不爱|平时|通常|向来|一直|以后|每次|总是|习惯|今后|记住|记一下|别忘"
)
_CATEGORY_CUES = {
    "身份": re.compile(
        r"我叫|我的?名字|我的?姓名|我是(?!说)|本人|今年.{0,4}岁|住在|生活在|来自|老家|出生|生日|性别|昵称|生于"
    ),
    "职业": re.compile(
        r"我是(?!说)|我的?(职业|职位|公司|工作|岗位|行业)|在.{0,12}(公司|工作|上班)|从事|任职|待业|失业|找工作|转型|工程师|设计师|产品经理|运营|老师|开发|工作年份|工作经历|就职|我做.{0,8}(前端|后端|全栈|开发|设计|产品|运营)"
    ),
    "教育": re.compile(r"毕业|就读|学校|大学|学院|专业|学历|学位|本科|硕士|博士|高中|中专|读书"),
    "技能": re.compile(
        r"技术栈|技能|擅长|熟悉|精通|掌握|会用|主要用|常用|平时用|主力|编程语言|框架|一直在学习|学过|学了"
    ),
    "项目": re.compile(
        r"我的?项目|我们在?做|我在做|正在做|主导|负责.{0,12}项目|主要项目|项目叫|产品叫|开发了|个人项目|开源项目|做.{0,8}(平台|系统|产品)"
    ),
    "目标": re.compile(
        r"目标|计划|打算|想成为|准备.{0,8}(考|转|找|学)|未来|长期|希望.{0,8}(成为|做到|完成|转型)|正在.{0,8}(学习|自学|转型|成为|准备)|想.{0,12}(学习|成为|转型|掌握|提升)"
    ),
    "偏好": _PERSISTENT_CUE,
    "习惯": _PERSISTENT_CUE,
    "沟通": re.compile(
        r"以后|今后|每次|总是|一直|平时|通常|向来|习惯|记住|记一下|别忘|回答.{0,8}(先|别|不要|直接|简洁|详细)"
    ),
    "关系": re.compile(
        r"爸爸|妈妈|父亲|母亲|妻子|丈夫|女朋友|男朋友|朋友|同事|领导|老板|孩子|女儿|儿子|家人|配偶|结婚|"
        r"宠物|(?:我家|我的|家里|养了|养的|有一只).{0,8}(?:猫|狗|犬|兔|仓鼠|鹦鹉|鸟|鱼)|"
        r"(?:猫|狗|犬|兔|鼠|鸟|鱼).{0,4}(?:叫|名字|岁)"
    ),
    "约束": re.compile(
        r"以后|今后|每次|总是|一直|必须|禁止|不要|不能|不得|务必|始终|永远|记住|记一下|别忘"
    ),
    "兴趣": _PERSISTENT_CUE,
    "其他": re.compile(r"记住|记一下|别忘"),
}


def _normalize_text(text: str) -> str:
    return " ".join((text or "").split()).strip()


def is_platform_injected(content: str) -> bool:
    """平台系统备注以 user 角色注入时，不能作为用户发言进入记忆提取。"""
    text = content or ""
    return any(marker in text for marker in _PLATFORM_NOTE_MARKERS)


def is_skill_task_message(content: str) -> bool:
    """识别“安装/选用/切换 Skill”这类一次性操作消息，不作为记忆来源。"""
    text = _normalize_text(content)
    if not text or not _SKILL_WORD.search(text):
        return False
    return bool(_SKILL_COMMAND.search(text) or _SKILL_REF.search(text))


def is_extractable_user_message(content: str) -> bool:
    text = (content or "").strip()
    if not text:
        return False
    return not is_platform_injected(text) and not is_skill_task_message(text)


def quote_supported_by_source(quote: str, source: str) -> bool:
    """evidence_quote 必须是来源用户消息中的原文（仅忽略空白差异）。"""
    value = _normalize_text(quote).strip("\"'“”‘’")
    if len(value) < 2:
        return False
    return value in _normalize_text(source)


def preference_supported_by_source(category: str, source: str) -> bool:
    """偏好/习惯不能从一次性任务要求推断，来源消息需有长期/重复语义。"""
    if category == "习惯":
        return bool(_HABIT_MARKERS.search(source or ""))
    if category == "偏好":
        return bool(_PREFERENCE_MARKERS.search(source or ""))
    return True


def category_supported_by_source(category: str, source: str) -> bool:
    """类别级长期线索校验：来源消息没有对应长期陈述时直接拒绝。"""
    pattern = _CATEGORY_CUES.get(category)
    if pattern is None:
        return True
    return bool(pattern.search(source or ""))


_EXPLICIT_MEMORY_CUE = re.compile(r"记住|记一下|别忘|记下来|备忘")


def note_supported_by_source(source: str, priority: int = 0) -> bool:
    """自动提取默认只产出原子卡片；note 仅在用户明确要求记住背景时允许。"""
    return priority >= 10 or bool(_EXPLICIT_MEMORY_CUE.search(source or ""))


def candidate_supported_by_source(
    text: str, source: str, *, category: str | None = None
) -> bool:
    """挡掉模型把助手执行过程/当前任务参数硬挂到用户消息上的候选。"""
    if not source:
        return False
    if category and not category_supported_by_source(category, source):
        return False
    value = text or ""
    for path in _ARTIFACT_PATH.findall(value):
        if path.lower() not in source.lower():
            return False
    if _SKILL_WORD.search(value):
        tokens = _SKILL_TOKEN.findall(value)
        if tokens:
            if any(token.lower() not in source.lower() for token in tokens):
                return False
        elif not _SKILL_WORD.search(source):
            return False
        # 选用/安装/切换 Skill 是任务动作，不是用户的长期事实或偏好
        if _SKILL_MEMORY_ACTION.search(value) and (
            _SKILL_WORD.search(value) or _SKILL_REF.search(value)
        ):
            return False
    return True


def run_turns(run_id: str, max_turns: int = 10) -> list[dict[str, str]]:
    """读取截至当前 run 的最近对话，只保留 user / assistant。

    用 started_at <= 当前 run 定位，保证能拿到跨多个 run 的上下文；
    tool 角色的消息不参与提取（工具输出不能当作事实）。
    """
    db = SessionLocal()
    try:
        current = db.get(Run, run_id)
        if current is None or current.started_at is None:
            return []
        runs = db.execute(
            select(Run)
            .where(
                Run.conversation_id == current.conversation_id,
                Run.started_at <= current.started_at,
            )
            .order_by(Run.started_at.desc())
            .limit(max_turns)
        ).scalars().all()
        run_ids = [r.id for r in runs]
        if not run_ids:
            return []
        rows = db.execute(
            select(Message)
            # 使用 in 逻辑找到有效的 message
            .where(Message.run_id.in_(run_ids), Message.role.in_(("user", "assistant")))
            .order_by(Message.created_at, Message.seq)
        ).scalars().all()
        return [
            {"id": m.id, "run_id": m.run_id, "role": m.role, "content": m.content}
            for m in rows
            if m.role != "user" or is_extractable_user_message(m.content)
        ]
    finally:
        db.close()


def message_is_user_evidence(run_id: str, message_id: str) -> bool:
    """防止模型把助手的话/搜索结果当作用户事实。"""
    db = SessionLocal()
    try:
        row = db.scalar(
            select(Message).where(
                Message.id == message_id,
                Message.run_id == run_id,
                Message.role == "user",
            )
        )
        return row is not None and is_extractable_user_message(row.content)
    finally:
        db.close()