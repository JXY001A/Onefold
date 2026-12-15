import { useCallback, useEffect, useRef, useState } from "react";
import {
  ATTACHMENT_MAX_COUNT,
  deleteAttachment,
  fetchAttachment,
  pendingAttachment,
  uploadAttachment,
  type PendingAttachment,
} from "../lib/attachments";
const POLL_MS = 1200;
const MAX_POLLS = 120;

/** 输入区待发送附件：多文件并行上传，逐个轮询后台解析状态。 */
export function useChatAttachments(onError: (message: string) => void) {
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const itemsRef = useRef<PendingAttachment[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => {
      alive.current = false;
      pending.forEach((timer) => clearTimeout(timer));
      pending.clear();
      itemsRef.current.forEach((item) => {
        if (item.localPreviewUrl) URL.revokeObjectURL(item.localPreviewUrl);
      });
    };
  }, []);

  const apply = useCallback((updater: (items: PendingAttachment[]) => PendingAttachment[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setAttachments(next);
  }, []);

  const patch = useCallback(
    (localId: string, changes: Partial<PendingAttachment>) => {
      if (!itemsRef.current.some((item) => item.localId === localId)) return;
      apply((items) =>
        items.map((item) => (item.localId === localId ? { ...item, ...changes } : item)),
      );
    },
    [apply],
  );

  const stopPolling = useCallback((localId: string) => {
    const timer = timers.current.get(localId);
    if (timer) clearTimeout(timer);
    timers.current.delete(localId);
  }, []);

  const poll = useCallback(
    (localId: string, attachmentId: string, round = 0) => {
      if (!alive.current || !itemsRef.current.some((item) => item.localId === localId)) return;
      const timer = setTimeout(async () => {
        if (!alive.current || !itemsRef.current.some((item) => item.localId === localId)) return;
        try {
          const data = await fetchAttachment(attachmentId);
          if (!alive.current || !itemsRef.current.some((item) => item.localId === localId)) return;
          const status = data.status;
          patch(localId, { file: data.file, status, error: data.error ?? null });
          if (status === "ready" || status === "failed") {
            timers.current.delete(localId);
            return;
          }
        } catch {
          // 网络抖动时继续重试，直到超时；最终状态由后端决定
        }
        if (round + 1 < MAX_POLLS) {
          poll(localId, attachmentId, round + 1);
        } else {
          patch(localId, { status: "failed", error: "解析超时，请确认附件 worker 正在运行后重试" });
          onError("附件解析超时，请确认 attachment-worker 正在运行");
        }
      }, POLL_MS);
      timers.current.set(localId, timer);
    },
    [onError, patch],
  );

  const track = useCallback(
    async (localId: string, upload: File) => {
      try {
        const data = await uploadAttachment(upload);
        if (!alive.current || !itemsRef.current.some((item) => item.localId === localId)) {
          // 上传期间用户已移除或页面已离开：清理刚生成的暂存附件
          void deleteAttachment(data.attachment_id).catch(() => {});
          return;
        }
        patch(localId, {
          attachmentId: data.attachment_id,
          file: data.file,
          status: data.status,
          error: data.error ?? null,
        });
        if (data.status !== "ready" && data.status !== "failed") {
          poll(localId, data.attachment_id);
        }
      } catch (exc) {
        if (!alive.current || !itemsRef.current.some((item) => item.localId === localId)) return;
        const message = (exc as Error).message || "上传失败";
        patch(localId, { status: "failed", error: message });
        onError(`${upload.name} 上传失败：${message}`);
      }
    },
    [onError, patch, poll],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const current = itemsRef.current;
      const room = ATTACHMENT_MAX_COUNT - current.length;
      if (room <= 0) {
        onError(`单条消息最多 ${ATTACHMENT_MAX_COUNT} 个附件`);
        return;
      }
      if (files.length > room) {
        onError(`单条消息最多 ${ATTACHMENT_MAX_COUNT} 个附件，已保留前 ${room} 个`);
      }
      const accepted = files.slice(0, room);
      const added = accepted.map((file) => {
        const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        return { localId, item: pendingAttachment(file, localId) };
      });
      apply((items) => [...items, ...added.map((entry) => entry.item)]);
      accepted.forEach((file, index) => {
        void track(added[index].localId, file);
      });
    },
    [apply, onError, track],
  );

  const remove = useCallback(
    (localId: string) => {
      stopPolling(localId);
      const target = itemsRef.current.find((item) => item.localId === localId);
      if (target?.localPreviewUrl) URL.revokeObjectURL(target.localPreviewUrl);
      apply((items) => items.filter((item) => item.localId !== localId));
      if (target?.attachmentId) {
        void deleteAttachment(target.attachmentId).catch(() => {});
      }
    },
    [apply, stopPolling],
  );

  /** 发送成功后清空待发送列表；附件已绑定到本轮，不再删除。 */
  const clear = useCallback(() => {
    timers.current.forEach((timer) => clearTimeout(timer));
    timers.current.clear();
    itemsRef.current.forEach((item) => {
      if (item.localPreviewUrl) URL.revokeObjectURL(item.localPreviewUrl);
    });
    itemsRef.current = [];
    setAttachments([]);
  }, []);

  return { attachments, addFiles, remove, clear };
}
