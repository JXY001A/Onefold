import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import CopyButton from "./CopyButton";

type Props = { svg: string; code: string; onClose: () => void };

const ZOOM_STEPS = [1, 1.25, 1.5, 2, 2.5, 3];

/** 图表全屏弹窗：按档放大查看，超出时滚动；打开期间正文里的原图卸载，避免 svg id 重复。 */
export default function MermaidZoom({ svg, code, onClose }: Props) {
  const [zoomIndex, setZoomIndex] = useState(0);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-dark-background/80 data-[state=open]:animate-overlay-in" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-32px)] max-w-[1280px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-light-outline-variant bg-light-surface shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface"
        >
          <header className="flex shrink-0 items-center gap-gutter-sm border-b border-light-outline-variant px-gutter-md py-gutter-sm dark:border-dark-outline-variant">
            <Dialog.Title className="min-w-0 flex-1 font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Mermaid 图表
            </Dialog.Title>
            <Button
              variant="ghost"
              size="icon"
              aria-label="缩小"
              title="缩小"
              disabled={zoomIndex === 0}
              onClick={() => setZoomIndex((index) => Math.max(0, index - 1))}
            >
              <Icon name="zoom_out" size={16} />
            </Button>
            <span className="min-w-[44px] text-center font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {Math.round(ZOOM_STEPS[zoomIndex] * 100)}%
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="放大"
              title="放大"
              disabled={zoomIndex === ZOOM_STEPS.length - 1}
              onClick={() => setZoomIndex((index) => Math.min(ZOOM_STEPS.length - 1, index + 1))}
            >
              <Icon name="zoom_in" size={16} />
            </Button>
            <CopyButton text={code} label="复制 Mermaid 源码" />
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭" title="关闭 (Esc)">
                <Icon name="close" size={16} />
              </Button>
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-auto p-gutter-md">
            <div
              className="mermaid-zoom-canvas"
              style={{ width: `${ZOOM_STEPS[zoomIndex] * 100}%` }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
