/** 从最后一条 assistant 的工具结果中提取当前 Run 的计划快照。 */

import type { ChatMessage } from "./chat";
import type { RunPlan } from "./planTypes";

export function extractPlan(messages: ChatMessage[]): RunPlan | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role !== "assistant") continue;
    const tools = message.tools ?? [];
    for (let j = tools.length - 1; j >= 0; j -= 1) {
      const data = tools[j].data;
      if (data?.kind === "plan" && data.plan) return data.plan;
    }
    return null;
  }
  return null;
}
