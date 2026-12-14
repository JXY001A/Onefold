"""Trace 采集器：只在内存里累计，由 finalizer 一次性落库。

存储失败不能影响聊天；因此这里不碰数据库，也不抛业务异常。
"""

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone

from app.services.history.history_summary import estimate_tokens
from ..context.snapshot import build_context_snapshot

META_MAX_BYTES = 4096


@dataclass
class TraceStep:
    # 步骤编号
    step: int
    # 步骤类型
    kind: str
    # 步骤名称
    name: str
    # 开始时间
    started_at: datetime
    # 耗时毫秒
    elapsed_ms: int = 0
    # 输入令牌数
    tokens_in: int = 0
    # 输出令牌数
    tokens_out: int = 0
    # 成本
    cost: float | None = None
    # 错误信息
    error: str | None = None
    # 可见性
    visibility: str = "owner"
    # 元数据 JSON
    meta_json: str | None = None


@dataclass
class TraceCollector:
    run_id: str
    steps: list[TraceStep] = field(default_factory=list)
    context_chunks: list[dict] = field(default_factory=list)
    context_tools: list[dict] = field(default_factory=list)
    context_snapshots: list[dict] = field(default_factory=list)

    def add(
        self,
        *,
        kind: str,
        name: str,
        elapsed_ms: int = 0,
        tokens_in: int = 0,
        tokens_out: int = 0,
        cost: float | None = None,
        error: str | None = None,
        meta: dict | None = None,
        visibility: str = "owner",
    ) -> None:
        """追加一步；meta 超限时只保留键名，避免单行撑大数据库。"""
        raw = json.dumps(meta or {}, ensure_ascii=False, default=str)
        if len(raw.encode("utf-8")) > META_MAX_BYTES:
            raw = json.dumps(
                {"truncated": True, "keys": sorted((meta or {}).keys())[:20]},
                ensure_ascii=False,
            )
        self.steps.append(
            TraceStep(
                step=len(self.steps) + 1,
                kind=kind,
                name=name[:64],
                started_at=datetime.now(timezone.utc),
                elapsed_ms=max(0, int(elapsed_ms)),
                tokens_in=max(0, int(tokens_in)),
                tokens_out=max(0, int(tokens_out)),
                cost=cost,
                error=(error or "")[:2000] or None,
                visibility=visibility,
                meta_json=raw,
            )
        )

    def add_status(self, *, step: int, text: str) -> None:
        self.add(
            kind="context",
            name="status_bar",
            meta={
                "step": step,
                "chars": len(text),
                "text": text[:3800],
            },
        )

    def add_context(
        self,
        messages: list[dict],
        chunks: list[dict],
        memory_text: str,
        tools: list[dict] | None = None,
    ) -> None:
        self.context_chunks = chunks
        self.context_tools = tools or []
        system = "".join(m.get("content") or "" for m in messages if m.get("role") == "system")
        history = "".join(m.get("content") or "" for m in messages if m.get("role") != "system")
        rag = "".join(c.get("text") or "" for c in chunks)
        self.add(
            kind="context",
            name="prepare_context",
            meta={
                "system_tokens": estimate_tokens(system),
                "history_tokens": estimate_tokens(history),
                "memory_tokens": estimate_tokens(memory_text),
                "rag_tokens": estimate_tokens(rag),
                "chunks": len(chunks),
                "estimated": True,
            },
        )

    def add_context_snapshot(self, step, messages, status_bar, usage) -> None:
        snapshot = build_context_snapshot(
            step=step,
            messages=messages,
            status_bar=status_bar,
            tools=self.context_tools,
            chunks=self.context_chunks,
            usage=usage,
        )
        if snapshot is not None:
            self.context_snapshots.append(snapshot)

    def update_context_snapshot(self, step, messages, status_bar, usage) -> None:
        """工具执行后刷新当前 step，工具结果必须进入洞察快照。"""
        snapshot = build_context_snapshot(
            step=step,
            messages=messages,
            status_bar=status_bar,
            tools=self.context_tools,
            chunks=self.context_chunks,
            usage=usage,
        )
        if snapshot is None:
            return
        for index, existing in enumerate(self.context_snapshots):
            if existing.get("step") == step:
                self.context_snapshots[index] = snapshot
                return
        self.context_snapshots.append(snapshot)

    def add_retrieval(self, chunks: list[dict], top_k: int, rerank: bool) -> None:
        self.add(
            kind="retrieval",
            name="retrieve",
            meta={
                "selected": len(chunks),
                "top_k": top_k,
                "rerank": rerank,
                "chunk_ids": [c.get("chunk_id") for c in chunks][:20],
            },
        )

    def add_model(
        self,
        *,
        model: str,
        elapsed_ms: int,
        tokens_in: int,
        tokens_out: int,
        cost: float | None,
        estimated: bool,
        error: str | None = None,
    ) -> None:
        self.add(
            kind="model",
            name=model,
            elapsed_ms=elapsed_ms,
            tokens_in=tokens_in,
            tokens_out=tokens_out,
            cost=cost,
            error=error,
            meta={"estimated": estimated},
        )

    def add_tool(self, name: str, args: str, ok: bool, elapsed_ms: int, error: str | None) -> None:
        self.add(
            kind="tool",
            name=name,
            elapsed_ms=elapsed_ms,
            error=None if ok else error,
            meta={"args": (args or "").replace("\n", " ")[:120], "ok": ok},
        )

    def add_fallback(self, capability: str, reason: str) -> None:
        self.add(kind="fallback", name=capability, meta={"reason": reason[:200]})

    def add_citation(self, items: list[dict]) -> None:
        self.add(
            kind="citation",
            name="validate_citations",
            meta={
                "count": len(items),
                "valid": sum(1 for item in items if item.get("valid")),
                "invalid": sum(1 for item in items if not item.get("valid")),
                "sources": len({item.get("document_id") for item in items if item.get("valid")}),
            },
        )
