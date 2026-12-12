"""工具调用的展示摘要与 OpenAI 结构转换。"""

BRIEF_MAX = 120


def brief(raw: str) -> str:
    """工具参数摘要：前端只用来显示“搜了什么”，不必给全文。"""
    text = (raw or "").replace("\n", " ")
    return text[:BRIEF_MAX] + ("…" if len(text) > BRIEF_MAX else "")


def openai_call(call: dict, step: int, index: int) -> dict:
    """把累加器里的调用转成 OpenAI 格式；上游没给 id 时自己造一个。"""
    return {
        "id": call.get("id") or f"call_{step}_{index}",
        "type": "function",
        "function": {
            "name": call.get("name") or "",
            "arguments": call.get("arguments") or "{}",
        },
    }
