"""usage 读取与估算：上游不提供 usage 时，明确走估算路径。"""

from ..history.history_summary import estimate_tokens


def read_usage(usage: dict | None) -> tuple[int, int]:
    """兼容 OpenAI/DeepSeek 的字段名；缺失返回 0。"""
    if not isinstance(usage, dict):
        return 0, 0
    tokens_in = usage.get("prompt_tokens", usage.get("input_tokens", 0)) or 0
    tokens_out = usage.get("completion_tokens", usage.get("output_tokens", 0)) or 0
    return int(tokens_in), int(tokens_out)


def read_cache_usage(usage: dict | None) -> tuple[int, int]:
    """读取缓存命中/未命中；不同 Provider 字段不同，缺失返回 (0, 0)。"""
    if not isinstance(usage, dict):
        return 0, 0
    hit = int(usage.get("prompt_cache_hit_tokens") or 0)
    miss = int(usage.get("prompt_cache_miss_tokens") or 0)
    if hit or miss:
        return hit, miss
    details = usage.get("prompt_tokens_details")
    cached = details.get("cached_tokens") if isinstance(details, dict) else None
    if cached is None:
        return 0, 0
    tokens_in, _ = read_usage(usage)
    cached = int(cached or 0)
    return cached, max(0, tokens_in - cached)


def estimate_tokens_for(messages: list[dict], content: str) -> tuple[int, int]:
    """输入按消息正文估算，输出按本次生成正文估算。"""
    prompt = 0
    for message in messages:
        prompt += estimate_tokens(str(message.get("content") or ""))
        for call in message.get("tool_calls") or []:
            prompt += estimate_tokens(str((call.get("function") or {}).get("arguments") or ""))
    return prompt, estimate_tokens(content or "")


def merge_usage(
    total: dict,
    *,
    tokens_in: int,
    tokens_out: int,
    cost: float | None,
    pricing_version: str,
    estimated: bool,
) -> None:
    """把单步 usage 累加进本轮总账；任一步未配置价格则总成本标空。"""
    total["tokens_in"] += tokens_in
    total["tokens_out"] += tokens_out
    total["estimated"] = total["estimated"] or estimated
    total["pricing_version"] = pricing_version
    if cost is None:
        total["cost"] = None
    elif total["cost"] is not None:
        total["cost"] += cost
