import * as Dialog from "@radix-ui/react-dialog";
import type { ContextItem, ContextItemDetail as Detail } from "../../../lib/context";
import { contextItemBodyText, tokenLabel } from "../../../lib/contextInsight";
import CopyButton from "../../common/CopyButton";
import Button from "../../ui/button";
import Icon from "../../ui/Icon";
import ContextItemDetail from "./ContextItemDetail";

type Props = {
  item: ContextItem | null;
  categoryLabel: string;
  detail: Detail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
};

/** 条目全屏弹窗（Radix Dialog）：查看完整正文、复制全部内容与分块复制，Esc/遮罩关闭。 */
export default function ContextItemModal({ item, categoryLabel, detail, loading, error, onClose }: Props) {
  if (!item) return null;
  const plain = contextItemBodyText(item, detail);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 data-[state=open]:animate-overlay-in dark:bg-dark-background/80" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[84vh] w-[calc(100%-32px)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-light-outline-variant bg-light-surface shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface"
        >
            <header className="flex shrink-0 items-center gap-gutter-sm border-b border-light-outline-variant px-gutter-md py-gutter-sm dark:border-dark-outline-variant">
              <Dialog.Title className="min-w-0 flex-1 truncate font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                {item.title}
              </Dialog.Title>
              <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">
                {categoryLabel} · {tokenLabel(item.tokens)}
              </span>
              <CopyButton text={plain} label="复制全部内容" />
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="关闭" title="关闭 (Esc)">
                  <Icon name="close" size={16} />
                </Button>
              </Dialog.Close>
            </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-gutter-md">
            <ContextItemDetail item={item} detail={detail} loading={loading} error={error} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
