"""Run Diff：只比较已落库的 spec/trace/citation 证据。"""

from itertools import zip_longest

from sqlalchemy.orm import Session

from .lab_runs import run_detail


def _item(key: str, left, right) -> dict:
    if left is None or right is None:
        status = "missing"
    elif left == right:
        status = "same"
    else:
        status = "changed"
    delta = None
    if isinstance(left, (int, float)) and isinstance(right, (int, float)):
        delta = right - left
    return {"key": key, "left": left, "right": right, "delta": delta, "status": status, "detail": None}


def _items(values: list[tuple[str, object, object]]) -> list[dict]:
    return [_item(key, left, right) for key, left, right in values]


def _by_kind(detail: dict, kind: str) -> dict:
    return next((row.get("meta") or {} for row in detail["trace"] if row["kind"] == kind), {})


def _trace_rows(detail: dict, kind: str) -> list[dict]:
    return [row for row in detail["trace"] if row["kind"] == kind]


def _tool_items(left: dict, right: dict) -> list[dict]:
    rows = []
    left_rows = _trace_rows(left, "tool")
    right_rows = _trace_rows(right, "tool")
    for index, (a, b) in enumerate(zip_longest(left_rows, right_rows), 1):
        left_meta = (a or {}).get("meta") or {}
        right_meta = (b or {}).get("meta") or {}
        rows.append(
            {
                "key": f"tool[{index}]",
                "left": (a or {}).get("name"),
                "right": (b or {}).get("name"),
                "delta": None,
                "status": "missing" if a is None or b is None else "same" if a == b else "changed",
                "detail": {
                    "left": {"ok": left_meta.get("ok"), "elapsed_ms": (a or {}).get("elapsed_ms")},
                    "right": {"ok": right_meta.get("ok"), "elapsed_ms": (b or {}).get("elapsed_ms")},
                },
            }
        )
    return rows


def _controls(left_spec: dict, right_spec: dict) -> tuple[dict, list[str]]:
    def flag(spec: dict, key: str) -> str:
        enabled = ((spec.get(key) or {}).get("enabled"))
        if enabled is True:
            return "on"
        if enabled is False:
            return "off"
        return "unknown"

    controls = {
        "history": flag(left_spec, "history") if flag(left_spec, "history") == flag(right_spec, "history") else "unknown",
        "memory": flag(left_spec, "memory") if flag(left_spec, "memory") == flag(right_spec, "memory") else "unknown",
        "corpus": "unknown",
    }
    confounders = [key for key in ("history", "memory") if controls[key] == "on"]
    if controls["corpus"] == "unknown":
        confounders.append("corpus")
    return controls, confounders


def build_diff(db: Session, left_run, right_run, *, full: bool) -> dict:
    left = run_detail(db, left_run, full=full)
    right = run_detail(db, right_run, full=full)
    left_spec = left["spec"] or {}
    right_spec = right["spec"] or {}
    left_context = _by_kind(left, "context")
    right_context = _by_kind(right, "context")
    left_retrieval = _by_kind(left, "retrieval")
    right_retrieval = _by_kind(right, "retrieval")
    left_citations = left["citations"]
    right_citations = right["citations"]
    controls, confounders = _controls(left_spec, right_spec)

    def cite_count(items: list[dict]) -> int:
        return len(items)

    def valid_count(items: list[dict]) -> int:
        return sum(1 for item in items if item.get("valid"))

    def source_count(items: list[dict]) -> int:
        return len({item.get("document_id") for item in items if item.get("document_id")})

    sections = [
        {
            "section": "meta",
            "items": _items([
                ("task_hash", left["run"]["task_hash"], right["run"]["task_hash"]),
                ("status", left["run"]["status"], right["run"]["status"]),
            ]),
        },
        {
            "section": "spec",
            "items": _items([
                ("model", left_spec.get("model"), right_spec.get("model")),
                ("temperature", left_spec.get("temperature"), right_spec.get("temperature")),
                ("tools", ",".join(left_spec.get("tools") or []), ",".join(right_spec.get("tools") or [])),
                ("max_steps", left_spec.get("max_steps"), right_spec.get("max_steps")),
                ("retrieval.enabled", (left_spec.get("retrieval") or {}).get("enabled"), (right_spec.get("retrieval") or {}).get("enabled")),
                ("history.enabled", (left_spec.get("history") or {}).get("enabled"), (right_spec.get("history") or {}).get("enabled")),
                ("memory.enabled", (left_spec.get("memory") or {}).get("enabled"), (right_spec.get("memory") or {}).get("enabled")),
            ]),
        },
        {
            "section": "context",
            "items": _items([
                (key, left_context.get(key), right_context.get(key))
                for key in ("system_tokens", "history_tokens", "memory_tokens", "rag_tokens", "chunks")
            ]),
        },
        {
            "section": "retrieval",
            "items": _items([
                (key, left_retrieval.get(key), right_retrieval.get(key))
                for key in ("selected", "top_k", "rerank")
            ]),
        },
        {"section": "tools", "items": _tool_items(left, right)},
        {
            "section": "citations",
            "items": _items([
                ("count", cite_count(left_citations), cite_count(right_citations)),
                ("valid", valid_count(left_citations), valid_count(right_citations)),
                ("sources", source_count(left_citations), source_count(right_citations)),
            ]),
        },
        {
            "section": "outcome",
            "items": _items([
                ("status", left["run"]["status"], right["run"]["status"]),
                ("answer_chars", len(left["answer"] or ""), len(right["answer"] or "")),
            ]),
        },
        {
            "section": "cost",
            "items": _items([
                ("tokens_in", left["run"]["tokens_in"], right["run"]["tokens_in"]),
                ("tokens_out", left["run"]["tokens_out"], right["run"]["tokens_out"]),
                ("cost", left["run"]["cost"], right["run"]["cost"]),
                ("duration_ms", left["run"]["duration_ms"], right["run"]["duration_ms"]),
            ]),
        },
    ]
    return {
        "comparable": left_run.task_hash == right_run.task_hash,
        "task_hash": left_run.task_hash,
        "controls": controls,
        "confounders": confounders,
        "left": {"run": left["run"], "spec": left_spec},
        "right": {"run": right["run"], "spec": right_spec},
        "sections": sections,
    }
