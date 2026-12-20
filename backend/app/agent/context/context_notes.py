"""系统生成的上下文备注。

这些消息借用 user 槽位追加到对话中，但内容由 Agent 框架生成，
不是终端用户输入；`_note` 只用于内部识别，发送给模型前必须剥离。
"""

NOTE_TITLE = "[系统生成上下文｜不是用户输入]"


def system_note(kind: str, content: str, *, meta: dict | None = None) -> dict:
    """构造一条可识别的系统备注；kind 用于调试与后续筛选。

    meta 是只给平台快照/洞察使用的内部元数据，发送模型前由 strip_internal 剥离。
    """
    note = {
        "role": "user",
        "content": (
            f"{NOTE_TITLE}\n"
            f'<system_context kind="{kind}">\n'
            f"{content.strip()}\n"
            "</system_context>"
        ),
        "_note": True,
        "_kind": kind,
    }
    if meta:
        note["_meta"] = meta
    return note


def is_note(message: dict) -> bool:
    return bool(message.get("_note"))


def strip_internal(messages: list[dict]) -> list[dict]:
    """发送给模型前移除 `_note` 等内部字段。"""
    return [
        {key: value for key, value in message.items() if not key.startswith("_")}
        for message in messages
    ]
