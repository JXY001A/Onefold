"""把两条真实 Run 导出成公开静态 Demo（脱敏、无数据库 ID）。

用法（在 backend/ 下）：
    ../.venv/bin/python ../scripts/export_demo_runs.py \
        --left <run-id> --right <run-id>
"""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))

from app.db import SessionLocal  # noqa: E402
from app.models import Run  # noqa: E402
from app.services.lab_diff import build_diff  # noqa: E402
from app.services.lab_runs import run_detail  # noqa: E402

OUT = BACKEND.parent / "frontend" / "public" / "demo" / "runs" / "run-diff.json"


def _citation(item: dict) -> dict:
    return {
        "id": item.get("id"),
        "kind": item.get("kind") or "document",
        "filename": item.get("filename") or "",
        "page": item.get("page"),
        "heading_path": item.get("heading_path") or "",
        "snippet": (item.get("snippet") or "")[:200],
        "valid": bool(item.get("valid")),
    }


def _trace(rows: list[dict]) -> list[dict]:
    out = []
    for row in rows:
        meta = dict(row.get("meta") or {})
        meta.pop("args", None)  # 公开 Demo 不放工具参数原文
        out.append(
            {
                "step": row.get("step"),
                "kind": row.get("kind"),
                "name": row.get("name"),
                "elapsed_ms": row.get("elapsed_ms"),
                "tokens_in": row.get("tokens_in"),
                "tokens_out": row.get("tokens_out"),
                "cost": row.get("cost"),
                "error": row.get("error"),
                "meta": meta,
            }
        )
    return out


def _side(detail: dict) -> dict:
    run = detail["run"]
    return {
        "label": run.get("spec_preset") or "run",
        "spec": {
            key: detail["spec"].get(key)
            for key in ("model", "tools", "max_steps", "history", "memory", "retrieval")
        },
        "tokens_in": run.get("tokens_in"),
        "tokens_out": run.get("tokens_out"),
        "duration_ms": run.get("duration_ms"),
        "citations": [_citation(item) for item in detail["citations"]],
        "trace": _trace(detail["trace"]),
        "answer_excerpt": (detail.get("answer") or "")[:300],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--left", required=True)
    parser.add_argument("--right", required=True)
    args = parser.parse_args()

    with SessionLocal() as db:
        left_run = db.get(Run, args.left)
        right_run = db.get(Run, args.right)
        if left_run is None or right_run is None:
            raise SystemExit("run not found")
        left = run_detail(db, left_run, full=False)
        right = run_detail(db, right_run, full=False)
        diff = build_diff(db, left_run, right_run, full=False)

    payload = {
        "question": left["run"].get("question"),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "left": _side(left),
        "right": _side(right),
        "sections": [
            {
                "section": section["section"],
                "items": [
                    {
                        "key": item["key"],
                        "left": item["left"],
                        "right": item["right"],
                        "delta": item["delta"],
                        "status": item["status"],
                        "detail": None,
                    }
                    for item in section["items"]
                ],
            }
            for section in diff["sections"]
        ],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(OUT)


if __name__ == "__main__":
    main()
