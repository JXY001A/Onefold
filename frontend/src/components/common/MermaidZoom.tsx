import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import CopyButton from "./CopyButton";

type Props = {
  svg: string;
  code: string;
  width: number;
  height: number;
  onClose: () => void;
  themeVars?: CSSProperties;
};

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 1.25;
const VIEWPORT_PADDING = 32;
const FALLBACK_SIZE = { width: 800, height: 600 };

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

/** 兜底从 SVG viewBox 读取原始尺寸，保证缩放按真实比例计算。 */
function svgViewBoxSize(svg: string): { width: number; height: number } | null {
  const match = svg.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  if (!match) return null;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** 图表全屏弹窗：默认适应窗口完整展示，支持缩小/放大与一键恢复适应，超出时滚动；打开期间正文里的原图卸载，避免 svg id 重复。 */
export default function MermaidZoom({ svg, code, width, height, onClose, themeVars }: Props) {
  const intrinsic = width > 0 && height > 0 ? { width, height } : svgViewBoxSize(svg) ?? FALLBACK_SIZE;
  const [zoom, setZoom] = useState<number | null>(null);
  const [fitZoom, setFitZoom] = useState<number | null>(null);
  // Portal 内的滚动容器挂载时机晚于首轮 layout effect，用回调 ref 驱动测量
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!viewport) return;
    const updateFit = () => {
      const availWidth = Math.max(viewport.clientWidth - VIEWPORT_PADDING, 1);
      const availHeight = Math.max(viewport.clientHeight - VIEWPORT_PADDING, 1);
      // 适应窗口且不超过原始尺寸，避免小图被强行放大
      const nextFit = clampZoom(Math.min(availWidth / intrinsic.width, availHeight / intrinsic.height, 1));
      setFitZoom(nextFit);
      setZoom((current) => current ?? nextFit);
    };
    updateFit();
    const observer = new ResizeObserver(updateFit);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [viewport, intrinsic.width, intrinsic.height]);

  const scale = zoom ?? fitZoom ?? 1;
  const isFit = fitZoom !== null && Math.abs(scale - fitZoom) < 0.005;
  const canPan = fitZoom !== null && scale > fitZoom + 0.001;
  const zoomIn = () =>
    setZoom((current) => clampZoom((current ?? fitZoom ?? 1) * ZOOM_STEP));
  const zoomOut = () =>
    setZoom((current) => clampZoom((current ?? fitZoom ?? 1) / ZOOM_STEP));

  const onPanStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canPan || event.button !== 0 || event.pointerType === "touch") return;
    const el = event.currentTarget;
    event.preventDefault();
    el.setPointerCapture(event.pointerId);
    panRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: el.scrollLeft,
      top: el.scrollTop,
    };
    setPanning(true);
  };
  const onPanMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    const el = event.currentTarget;
    el.scrollLeft = pan.left - (event.clientX - pan.x);
    el.scrollTop = pan.top - (event.clientY - pan.y);
  };
  const onPanEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (el.hasPointerCapture(event.pointerId)) {
      el.releasePointerCapture(event.pointerId);
    }
    panRef.current = null;
    setPanning(false);
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-dark-background/80 data-[state=open]:animate-overlay-in" />
        <Dialog.Content
          aria-describedby={undefined}
          style={themeVars}
          className="fixed left-1/2 top-1/2 z-50 flex h-[90vh] max-h-[90vh] w-[calc(100%-32px)] max-w-[1280px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-light-outline-variant bg-light-surface shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface"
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
              disabled={scale <= MIN_ZOOM + 0.001}
              onClick={zoomOut}
            >
              <Icon name="zoom_out" size={16} />
            </Button>
            <span className="min-w-[44px] text-center font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {Math.round(scale * 100)}%
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="放大"
              title="放大"
              disabled={scale >= MAX_ZOOM - 0.001}
              onClick={zoomIn}
            >
              <Icon name="zoom_in" size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="适应窗口"
              title="适应窗口"
              disabled={fitZoom === null || isFit}
              onClick={() => fitZoom !== null && setZoom(fitZoom)}
            >
              <Icon name="fit_screen" size={16} />
            </Button>
            <CopyButton text={code} label="复制 Mermaid 源码" />
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭" title="关闭 (Esc)">
                <Icon name="close" size={16} />
              </Button>
            </Dialog.Close>
          </header>
          <div
            ref={setViewport}
            onPointerDown={onPanStart}
            onPointerMove={onPanMove}
            onPointerUp={onPanEnd}
            onPointerCancel={onPanEnd}
            onLostPointerCapture={() => {
              panRef.current = null;
              setPanning(false);
            }}
            className={`min-h-0 flex-1 overflow-auto ${
              canPan ? (panning ? "cursor-grabbing select-none" : "cursor-grab") : ""
            }`}
          >
            <div className="flex min-h-full min-w-max items-center justify-center p-gutter-md">
              <div
                className="mermaid-zoom-canvas mermaid-stage"
                style={{
                  width: `${Math.round(intrinsic.width * scale)}px`,
                  height: `${Math.round(intrinsic.height * scale)}px`,
                  visibility: zoom === null ? "hidden" : undefined,
                }}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
