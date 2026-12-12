"""task_hash 口径：同问题稳定，跨版本 / 大小写不误合并。"""

from app.services.runs.task_hash import normalize_question, task_hash


def test_normalize_question_collapses_width_and_whitespace():
    assert normalize_question("  ＲＡＧ\t 是什么？\n") == "RAG 是什么?"


def test_task_hash_is_stable_and_versioned():
    first = task_hash("同一个问题")
    assert first == task_hash(" 同一个问题 ")
    assert first != task_hash("同一个问题", task_set_version="eval-v1")


def test_task_hash_keeps_case_sensitive_questions_apart():
    assert task_hash("RAG") != task_hash("rag")
