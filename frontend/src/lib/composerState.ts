import type { PendingAttachment } from "./attachments";

export type AttachmentProgress = {
  uploadingCount: number;
  failedCount: number;
  readyCount: number;
  blocked: boolean;
};

/** 输入区附件状态汇总：有上传/解析中或失败附件时禁止发送。 */
export function attachmentProgress(attachments: PendingAttachment[]): AttachmentProgress {
  const uploadingCount = attachments.filter(
    (item) => item.status !== "ready" && item.status !== "failed",
  ).length;
  const failedCount = attachments.filter((item) => item.status === "failed").length;
  const readyCount = attachments.filter(
    (item) => item.status === "ready" && item.attachmentId,
  ).length;
  return {
    uploadingCount,
    failedCount,
    readyCount,
    blocked: uploadingCount > 0 || failedCount > 0,
  };
}

export function composerSendTitle(
  locked: boolean,
  failedCount: number,
  uploadingCount: number,
  canSend: boolean,
): string | undefined {
  if (locked) return undefined;
  if (failedCount > 0) return "请先移除失败附件";
  if (uploadingCount > 0) return "附件处理中，请稍候";
  if (!canSend) return "输入问题或添加附件后发送";
  return undefined;
}

export function composerPlaceholder(
  locked: boolean,
  running: boolean,
  disabledReason?: string,
): string {
  if (locked) {
    if (running) return "Agent 正在处理当前任务，可随时停止或补充指令…";
    return disabledReason ?? "当前不可输入";
  }
  return "描述你的任务，输入 @ 引用资料或 Skill";
}
