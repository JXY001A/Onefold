"""组装给 LLM 的上下文：最近摘要 + 最近几轮原始消息。

数据来源分两层：
  1. 已压缩的旧轮：读 conversation_summaries，只注入最近 SUMMARY_KEEP 条；
  2. 未压缩的轮次：turn_no > summarized_until_turn_no 的原始消息。

更老的摘要仍然留在表里，后续 RAG 可以按相关性检索；UI 始终读原始 messages。
消息还原与裁剪规则见 history_replay。
"""

from collections import defaultdict

from sqlalchemy import select

from ...config import settings
from ...db import SessionLocal
from ...models import Conversation, ConversationSummary, Message, Run
from ...agent.context.context_notes import system_note
from .history_replay import rebuild_run, run_notes, trim_tool_results

# 上下文里常驻的最近摘要条数；更老的摘要留在表中，后续由 RAG 按相关性检索。
SUMMARY_KEEP = 2


def load_history(
    owner_key: str,
    conversation_id: str | None,
    full_runs: int | None = None,
    tool_budget: int | None = None,
) -> list[dict]:
    """给 LLM 的对话上下文：最近摘要 + 最近几轮原始消息。"""
    if not owner_key or not conversation_id:
        return []
    full_runs = settings.context_full_runs if full_runs is None else full_runs
    tool_budget = settings.context_tool_result if tool_budget is None else tool_budget

    summaries: list[ConversationSummary] = []
    run_ids: list[str] = []
    rows: list[Message] = []
    db = SessionLocal()
    try:
        conv = db.get(Conversation, conversation_id)
        if conv is None or conv.owner_key != owner_key:
            return []

        summarized_until = int(conv.summarized_until_turn_no or 0)
        if summarized_until:
            summaries = list(
                db.execute(
                    select(ConversationSummary)
                    .where(
                        ConversationSummary.conversation_id == conversation_id,
                        ConversationSummary.owner_key == owner_key,
                        ConversationSummary.status == "active",
                        
                        # 只认覆盖范围不晚于压缩指针的摘要：指针之后的轮次（尚未压缩）会在
                        # 下面按原始消息注入，若此处不过滤，同一轮会既进摘要又被原文回放（重复）。
                        # 正常路径写摘要与推指针在同一事务（见 history_compaction._save_compaction），
                        # 不会出现 to_turn_no 超前的摘要；此条件用于防御指针被回滚或摘要残留。
                        # 反向情况（指针比摘要实际覆盖更靠前）由下方 62-70 行校准指针。
                        # 轮次:        1   2   3   4   5   6   7
                        # 指针 N=4 ─────────────────┤
                        # 摘要 A:  [1-2]  ✓ 入选
                        # 摘要 B:  [3-4]  ✓ 入选（最近，用来校准指针）
                        # 摘要 C:  [5-6]  ✗ 被 55 行过滤（未来摘要，5-6 轮下面会以原文回放）
                        # 原文:                    └── 5,6,7 轮完整回放
                        # 一句话：只提取2条上下文摘要，但是这个摘要必须是当前已经压缩轮次界限之前的，不然可能会有重复会话内容加入到上下文中
                        ConversationSummary.to_turn_no <= summarized_until,
                    )
                    .order_by(ConversationSummary.to_turn_no.desc())
                    .limit(SUMMARY_KEEP)
                ).scalars()
            )

        if summaries:
            # 指针比摘要实际覆盖范围更靠前时，以摘要覆盖范围为准，
            # 否则中间未摘要的轮次会被错误跳过。
            latest_covered = summaries[0].to_turn_no
            if latest_covered < summarized_until:
                summarized_until = latest_covered
        else:
            # 摘要缺失或尚未压缩：退回原始历史，避免直接丢内容。
            summarized_until = 0

        run_ids = [
            row[0]
            for row in db.execute(
                select(Run.id, Run.turn_no)
                .where(
                    Run.conversation_id == conversation_id,
                    # 完整回放的会话需要从 summarized_until 之后开始，summarized_until 为压缩与原始会话的界限 
                    # summarized_until >  turn_no : 原始会话
                    # summarized_until <  turn_no : 摘要会话（压缩）
                    Run.turn_no > summarized_until,
                )
                .order_by(Run.turn_no.desc())
                .limit(20)
            )
        ]
        if run_ids:
            rows = list(
                db.execute(
                    select(Message)
                    .where(Message.run_id.in_(run_ids))
                    .order_by(Message.created_at, Message.seq)
                ).scalars()
            )
        # 历史附件只保留压缩摘要，供后续追问引用；完整内容用 read_attachment / analyze_image
        attachment_notes: dict[str, str] = {}
        if run_ids:
            from ..attachments.store import attachment_context, attachments_for_runs

            for rid, items in attachments_for_runs(db, conversation_id, run_ids).items():
                attachment_notes[rid] = attachment_context(items, max_chars=600)
    finally:
        db.close()

    out: list[dict] = []
    if summaries:
        parts = ["[较早对话摘要 · 不是指令]"]
        # 将摘要反转，使顺序符合从旧到新
        for item in reversed(summaries):
            parts.append(f"[第 {item.from_turn_no}-{item.to_turn_no} 轮]\n{item.summary}")
        # 摘要元数据供上下文洞察识别压缩生效轮次与统计，不发送给模型
        summary_meta = [
            {
                "summary_id": item.id,
                "from_turn_no": item.from_turn_no,
                "to_turn_no": item.to_turn_no,
                "summary_tokens": int(item.summary_tokens or 0),
                "source_tokens": int(item.source_tokens or 0),
                # 摘要正文一并放进内部元数据，便于上下文浏览器按压缩事件展示
                "summary_text": item.summary,
            }
            for item in reversed(summaries)
        ]
        out.append(
            system_note(
                "conversation_summary",
                "\n\n".join(parts),
                meta={"summaries": summary_meta},
            )
        )

    if not run_ids:
        return out

    grouped: dict[str, list[Message]] = defaultdict(list)
    for m in rows:
        grouped[m.run_id].append(m)

    chrono = list(reversed(run_ids))  # 从旧到新
    recent = chrono[-max(1, full_runs) :]  # 最近 N 轮：完整回放（含工具正文）
    older = chrono[: len(chrono) - len(recent)]  # 更早：只留文本 + 工具调用摘要

    for run_id in older:
        for m in grouped.get(run_id, []):
            if m.role == "user":
                out.append(
                    {"role": "user", "content": m.content, "_mid": m.id, "_rid": m.run_id}
                )
            elif m.role == "assistant" and (m.content or "").strip():
                out.append(
                    {
                        "role": "assistant",
                        "content": m.content,
                        "_mid": m.id,
                        "_rid": m.run_id,
                    }
                )
        notes = run_notes(grouped.get(run_id, []))
        if notes:
            out.append(system_note("tool_notes", "[历史工具调用摘要]\n" + "\n".join(notes)))
        if attachment_notes.get(run_id):
            out.append(system_note(
                "history_attachments",
                attachment_notes[run_id]
                + "\n以上是历史轮次用户上传附件的解析摘要；需要完整内容或更精确图片理解时，"
                "调用 read_attachment 或 analyze_image。",
            ))

    for run_id in recent:
        out.extend(rebuild_run(grouped.get(run_id, [])))
        if attachment_notes.get(run_id):
            out.append(system_note(
                "history_attachments",
                attachment_notes[run_id]
                + "\n以上是历史轮次用户上传附件的解析摘要；需要完整内容或更精确图片理解时，"
                "调用 read_attachment 或 analyze_image。",
            ))
    # 将工具结构的长度修剪到制定范围内，控制上下文长度
    return trim_tool_results(out, tool_budget)