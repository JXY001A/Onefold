import type { ChatMessage } from "./chat";

export type ChatTurn = {
  key: string;
  turnNo: number | null;
  runId?: string;
  /** 该轮在原始 messages 数组中的位置范围，用于窗口化与锚点定位 */
  start: number;
  end: number;
  messages: Array<{ message: ChatMessage; index: number }>;
  question: string;
  answer: string;
  toolCount: number;
};

export function plainMarkdown(raw: string): string {
  return (raw || "")
    .replace(/```[\s\S]*?```/g, " [代码片段] ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/(\*\*|__|~~)(.*?)\1/g, "$2")
    .replace(/[*_]/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clipSnippet(text: string, max = 72): string {
  const flat = plainMarkdown(text);
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** 按「用户提问 + 后续助手回答」折叠成轮次，供轮次锚点、窗口化与跳转使用。 */
export function groupTurns(messages: ChatMessage[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let current: ChatTurn | null = null;
  messages.forEach((message, index) => {
    const turnChanged =
      message.role === "user" ||
      !current ||
      (message.role === "assistant" &&
        current.turnNo != null &&
        message.turnNo != null &&
        message.turnNo !== current.turnNo);
    if (turnChanged) {
      current = {
        key: message.turnNo != null ? `turn-${message.turnNo}` : `turn-index-${index}`,
        turnNo: message.turnNo ?? null,
        runId: message.runId,
        start: index,
        end: index,
        messages: [],
        question: "",
        answer: "",
        toolCount: 0,
      };
      turns.push(current);
    }
    const turn = current as ChatTurn;
    if (turn.turnNo == null && message.turnNo != null) turn.turnNo = message.turnNo;
    if (!turn.runId && message.runId) turn.runId = message.runId;
    if (message.role === "user") {
      turn.question = clipSnippet(message.content, 160);
    } else {
      turn.toolCount += (message.tools ?? []).filter((tool) => tool.name !== "todo_write").length;
      if (!turn.answer) turn.answer = clipSnippet(message.content, 180);
    }
    turn.messages.push({ message, index });
    turn.end = index;
  });
  return turns;
}

/** 轮次摘要文案：优先用户问题，空内容时退回助手回答。 */
export function turnSummary(turn: ChatTurn): string {
  return turn.question || turn.answer || "空消息";
}

/** 找到目标轮次；优先 runId，其次 turnNo。 */
export function findTurnIndex(
  turns: ChatTurn[],
  target: { runId?: string; turnNo?: number },
): number {
  if (target.runId) {
    const byRun = turns.findIndex((turn) => turn.runId === target.runId);
    if (byRun >= 0) return byRun;
  }
  if (target.turnNo != null) {
    return turns.findIndex((turn) => turn.turnNo === target.turnNo);
  }
  return -1;
}
