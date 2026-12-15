import * as AlertDialog from "@radix-ui/react-alert-dialog";
import Button from "../ui/button";

type Props = {
  title: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/** 删除会话确认弹窗：提示会同时清理聊天记录、快照、附件与工作区文件。 */
export default function ConversationDeleteDialog({ title, busy, onCancel, onConfirm }: Props) {
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-dark-background/80 data-[state=open]:animate-overlay-in" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-light-outline-variant bg-light-surface p-gutter-lg focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface">
          <AlertDialog.Title className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            删除「{title}」？
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            删除后将清除该会话的聊天记录、上下文快照、附件与工作区文件，且无法恢复。
          </AlertDialog.Description>
          <div className="mt-gutter-lg flex justify-end gap-gutter-sm">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
                取消
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant="danger" size="sm" disabled={busy} onClick={onConfirm}>
                {busy ? "删除中…" : "确认删除"}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
