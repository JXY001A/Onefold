"""成本计算：价格由环境变量配置，代码不内置可能过期的价格。

未配置价格时返回 (None, "unconfigured")；调用方仍保留 token，
前端显示“成本未配置”，不把 0 当成免费。
"""

from ...config import settings


def cost_for(tokens_in: int, tokens_out: int) -> tuple[float | None, str]:
    """按百万 token 单价计算；任一单价缺失就整体视为未配置。"""
    price_in = settings.pricing_input_per_mtok
    price_out = settings.pricing_output_per_mtok
    if price_in is None or price_out is None:
        return None, "unconfigured"
    cost = (tokens_in * price_in + tokens_out * price_out) / 1_000_000
    return round(cost, 6), settings.pricing_version or "custom"
