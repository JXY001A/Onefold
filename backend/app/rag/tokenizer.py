"""检索分词：入库与查询共用同一套 jieba 搜索模式切词。"""

import jieba


def tokenize(text: str) -> list[str]:
    """中文用 jieba 搜索模式切词，英文/数字保留原词。"""
    return [token for token in jieba.cut_for_search(text or "") if token.strip()]
