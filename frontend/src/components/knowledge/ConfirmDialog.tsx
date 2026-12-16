import * as AlertDialog from "@radix-ui/react-alert-dialog";
import Button from "../ui/button";

type Props = {
  open: boolean;
  title: string;
  desc: string;
  confirmText?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ConfirmDialog({ open, title, desc, confirmText = "确认", danger = true, onCancel, onConfirm }: Props) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(value) => !value && onCancel()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[60] bg-black/50 data-[state=open]:animate-overlay-in" />
        <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[60] flex w-[calc(100%-32px)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 flex-col gap-gutter-md rounded-md border border-light-outline-variant bg-light-surface p-gutter-lg shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface">
          <AlertDialog.Title className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">{title}</AlertDialog.Title>
          <AlertDialog.Description className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{desc}</AlertDialog.Description>
          <div className="flex justify-end gap-gutter-sm pt-gutter-xs">
            <AlertDialog.Cancel asChild>
              <Button variant="ghost" size="sm" onClick={onCancel}>取消</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button variant={danger ? "danger" : "primary"} size="sm" onClick={onConfirm}>{confirmText}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
