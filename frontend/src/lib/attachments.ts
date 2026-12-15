/** 会话附件上传与解析状态。 */

import type { FileRef } from "./files";
import { normalizeFileRef } from "./files";
import { apiRequest } from "./http";

export type AttachmentStatus = "uploading" | "uploaded" | "parsing" | "ready" | "failed";

export type AttachmentPayload = {
  attachment_id: string;
  file: FileRef;
  status: AttachmentStatus;
  error?: string | null;
  kind?: string;
  parse_source?: string | null;
};

export type PendingAttachment = {
  localId: string;
  attachmentId?: string;
  file: FileRef;
  status: AttachmentStatus;
  error?: string | null;
  /** 本地图片预览 URL，移除/清空时需释放 */
  localPreviewUrl?: string;
};

export const ATTACHMENT_MAX_COUNT = 5;
export const ATTACHMENT_MAX_MB = 20;
export const IMAGE_ACCEPT = ".png,.jpg,.jpeg,.webp,.gif,.bmp";
export const DOCUMENT_ACCEPT =
  ".pdf,.docx,.txt,.md,.markdown,.csv,.json,.html,.htm,.py,.js,.jsx,.ts,.tsx,.css,.sh,.yaml,.yml,.toml,.xml";
export const ATTACHMENT_ACCEPT = `${IMAGE_ACCEPT},${DOCUMENT_ACCEPT}`;

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
}

export function pendingAttachment(file: File, localId: string): PendingAttachment {
  return {
    localId,
    status: "uploading",
    localPreviewUrl:
      isImageFile(file) && typeof URL !== "undefined" ? URL.createObjectURL(file) : undefined,
    file: normalizeFileRef({
      id: `pending:${localId}`,
      name: file.name,
      mime: file.type,
      size: file.size,
      preview_url: "",
      download_url: "",
    }),
  };
}

function toPayload(raw: AttachmentPayload): AttachmentPayload {
  return { ...raw, file: normalizeFileRef(raw.file) };
}

export async function uploadAttachment(file: File): Promise<AttachmentPayload> {
  const body = new FormData();
  body.append("file", file);
  const raw = await apiRequest<AttachmentPayload>("/api/attachments", {
    method: "POST",
    body,
  });
  return toPayload(raw);
}

export async function fetchAttachment(attachmentId: string): Promise<AttachmentPayload> {
  const raw = await apiRequest<AttachmentPayload>(`/api/attachments/${attachmentId}`);
  return toPayload(raw);
}

export async function deleteAttachment(attachmentId: string): Promise<void> {
  await apiRequest(`/api/attachments/${attachmentId}`, { method: "DELETE" });
}

export function attachmentStatusText(status: AttachmentStatus): string {
  if (status === "uploading") return "上传中";
  if (status === "uploaded" || status === "parsing") return "解析中";
  if (status === "ready") return "已就绪";
  return "解析失败";
}
