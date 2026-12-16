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
    if (running) return "当前轮次运行中，停止后可继续提问…";
    return disabledReason ?? "当前不可输入";
  }
  return "描述你的研究问题，输入 @ 选择 Skill 或知识页，或拖拽/粘贴图片与文档…";
}
