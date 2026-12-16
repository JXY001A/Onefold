import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import Icon from "../ui/Icon";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  desc?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
};

/** 知识库通用弹窗：Radix Dialog，焦点圈禁与 Esc 关闭由无头层提供。 */
export default function KnowledgeDialog({ open, onOpenChange, title, desc, children, footer, wide = false }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 data-[state=open]:animate-overlay-in" />
        <Dialog.Content
          aria-describedby={desc ? undefined : undefined}
          className={`fixed left-1/2 top-1/2 z-50 flex max-h-[88vh] w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-md border border-light-outline-variant bg-light-surface shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface ${
            wide ? "max-w-[680px]" : "max-w-[480px]"
          }`}
        >
          <header className="flex items-start justify-between gap-gutter-md border-b border-light-outline-variant px-gutter-lg py-gutter-md dark:border-dark-outline-variant">
            <div className="min-w-0">
              <Dialog.Title className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">{title}</Dialog.Title>
              {desc && <Dialog.Description className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{desc}</Dialog.Description>}
            </div>
            <Dialog.Close asChild>
              <button type="button" aria-label="关闭" className="rounded-sm p-1 text-light-on-surface-variant hover:bg-light-surface-container-high dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high">
                <Icon name="close" size={18} />
              </button>
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-gutter-lg py-gutter-md">{children}</div>
          {footer && <footer className="flex flex-wrap items-center justify-end gap-gutter-sm border-t border-light-outline-variant px-gutter-lg py-gutter-md dark:border-dark-outline-variant">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
