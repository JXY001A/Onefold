import * as AlertDialog from "@radix-ui/react-alert-dialog";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  title: string;
  desc: string;
  confirmText: string;
  onCancel: () => void;
  onConfirm: () => void;
};

/** 删除单条 / 清空全部的确认弹窗（Radix AlertDialog：确认类语义）。
 * 视觉与设计稿一致；Esc 关闭、点遮罩关闭、焦点圈禁、aria 朗读由无头层保证。 */
export default function MemoryConfirmModal({ title, desc, confirmText, onCancel, onConfirm }: Props) {
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/45 data-[state=open]:animate-overlay-in dark:bg-dark-background/80" />
        <AlertDialog.Content
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            onCancel();
          }}
          className="fixed left-1/2 top-1/2 z-50 flex w-[calc(100%-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col gap-gutter-md rounded-lg border border-light-outline-variant bg-light-surface p-gutter-lg focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface">
          <div className="flex items-start gap-gutter-sm">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-light-surface-container text-light-error-strong dark:bg-dark-surface-container dark:text-dark-error">
              <Icon name="warning" size={20} />
            </span>
            <div className="flex flex-col gap-gutter-xs">
              <AlertDialog.Title className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">{title}</AlertDialog.Title>
              <AlertDialog.Description className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{desc}</AlertDialog.Description>
            </div>
          </div>
          <div className="flex items-center justify-end gap-gutter-sm pt-gutter-xs">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost" size="sm" className="bg-light-surface-container dark:bg-dark-surface-container" onClick={onCancel}>
                取消
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant="danger" size="sm" onClick={onConfirm}>
                {confirmText}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
