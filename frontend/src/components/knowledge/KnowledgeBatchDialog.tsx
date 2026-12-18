import * as AlertDialog from "@radix-ui/react-alert-dialog";
import type { KnowledgeEditBatchItem } from "../../lib/knowledge";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  open: boolean;
  mode: "publish" | "discard";
  items: KnowledgeEditBatchItem[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/** 批量发布/放弃二次确认：逐篇展示预检冲突与警告，确认后允许部分成功。 */
export default function KnowledgeBatchDialog({ open, mode, items, busy, onCancel, onConfirm }: Props) {
  const publishing = mode === "publish";
  return (
    <AlertDialog.Root open={open} onOpenChange={(value) => !value && !busy && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[60] bg-black/50 data-[state=open]:animate-overlay-in" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[60] flex max-h-[80vh] w-[calc(100%-32px)] max-w-[520px] -translate-x-1/2 -translate-y-1/2 flex-col gap-gutter-sm rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface">
          <AlertDialog.Title className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            {publishing ? `批量发布 ${items.length} 篇待确认知识页` : `放弃 ${items.length} 篇待确认草稿`}
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="flex min-h-0 flex-1 flex-col gap-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <p>
                {publishing
                  ? "将逐篇重新检查并发布；冲突或检查失败的页面会单独失败，其余页面正常发布。"
                  : "放弃后这些草稿不再可发布，线上内容与 RAG 索引保持不变。"}
              </p>
              <ul className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-sm border border-light-outline-variant/70 bg-light-surface-container-low p-2 dark:border-dark-outline-variant/70 dark:bg-dark-surface-container-low">
                {items.map((item) => {
                  const preflight = item.preflight;
                  const conflict = Boolean(preflight?.conflict);
                  const errors = preflight?.checks.filter((check) => check.level === "error") ?? [];
                  const warnings = item.warnings ?? [];
                  const blocked = publishing && (conflict || errors.length > 0);
                  return (
                    <li key={item.version_id} className="flex flex-col gap-1 rounded-sm bg-light-surface px-2 py-1.5 dark:bg-dark-surface">
                      <div className="flex items-center gap-1.5">
                        <Icon
                          name={blocked ? "error" : publishing ? "task_alt" : "info"}
                          size={14}
                          className={
                            blocked
                              ? "shrink-0 text-light-error-strong dark:text-dark-error"
                              : "shrink-0 text-light-primary dark:text-dark-primary"
                          }
                        />
                        <span className="min-w-0 flex-1 truncate font-label text-label-sm text-light-on-surface dark:text-dark-on-surface" title={item.title}>
                          {item.title}
                        </span>
                        <span className="shrink-0 font-mono text-mono-sm text-light-outline dark:text-dark-outline">v{item.version_no}</span>
                      </div>
                      {blocked && (
                        <p className="pl-5 font-label text-label-xs text-light-error-strong dark:text-dark-error">
                          {conflict ? "页面已更新，需重新生成草稿" : errors.map((check) => check.text).join("；")}
                        </p>
                      )}
                      {publishing && !blocked && warnings.length > 0 && (
                        <p className="pl-5 font-label text-label-xs text-light-warning-strong dark:text-dark-warning">
                          {warnings.join("；")}
                        </p>
                      )}
                      {!publishing && item.change_summary && (
                        <p className="line-clamp-1 pl-5 font-body text-label-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {item.change_summary}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
              {publishing && items.some((item) => (item.warnings ?? []).length > 0) && (
                <p className="font-label text-label-xs text-light-warning-strong dark:text-dark-warning">
                  存在提醒项，确认后仍会继续发布可发布页面。
                </p>
              )}
            </div>
          </AlertDialog.Description>
          <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
                取消
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button
                variant={publishing ? "primary" : "danger"}
                size="sm"
                disabled={busy || items.length === 0}
                onClick={onConfirm}
              >
                {busy ? "处理中…" : publishing ? "确认批量发布" : "确认全部放弃"}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
