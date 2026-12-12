"""系统生成的上下文备注。

这些消息借用 user 槽位追加到对话中，但内容由 Agent 框架生成，
不是终端用户输入；`_note` 只用于内部识别，发送给模型前必须剥离。
"""

NOTE_TITLE = "[系统生成上下文｜不是用户输入]"


def system_note(kind: str, content: str) -> dict:
    """构造一条可识别的系统备注；kind 用于调试与后续筛选。"""
    return {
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


def is_note(message: dict) -> bool:
    return bool(message.get("_note"))


def strip_internal(messages: list[dict]) -> list[dict]:
    """发送给模型前移除 `_note` 等内部字段。"""
    return [
        {key: value for key, value in message.items() if not key.startswith("_")}
        for message in messages
    ]
