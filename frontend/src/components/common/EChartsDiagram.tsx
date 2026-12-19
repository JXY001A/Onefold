import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useTheme } from "../../context/ThemeContext";
import { buildChartOption } from "../../lib/chartOption";
import { CHART_TYPE_LABEL, type ChartSpec } from "../../lib/chartSpec";
import { loadECharts } from "../../lib/echarts";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import CopyButton from "./CopyButton";

type ChartHandle = {
  setOption: (option: unknown, options?: { notMerge?: boolean }) => void;
  resize: () => void;
  dispose: () => void;
  getDataURL: (options?: Record<string, unknown>) => string;
};

type Theme = "light" | "dark";

type Props = {
  spec: ChartSpec;
  /** 指定时覆盖默认高度（例如知识页中紧凑展示） */
  heightClass?: string;
};

function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split("\n").find((line) => line.trim())?.trim().slice(0, 180) || "图表渲染失败";
}

/** 图表实例生命周期：按需加载 ECharts、响应尺寸/主题/spec 变化，卸载时释放。 */
function useChartInstance(
  spec: ChartSpec,
  theme: Theme,
): {
  containerRef: RefObject<HTMLDivElement | null>;
  chartRef: RefObject<ChartHandle | null>;
  ready: boolean;
  error: string | null;
  setError: (message: string | null) => void;
} {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ChartHandle | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    loadECharts()
      .then((core) => {
        if (cancelled || !containerRef.current) return;
        const chart = core.init(containerRef.current, undefined, { renderer: "canvas" }) as unknown as ChartHandle;
        chartRef.current = chart;
        if (typeof ResizeObserver !== "undefined") {
          observer = new ResizeObserver(() => {
            // 容器尺寸变化触发的回调在 React 渲染链之外，需自行捕获 ECharts 异常
            try {
              chart.resize();
            } catch (exc) {
              setError(errorText(exc));
            }
          });
          observer.observe(containerRef.current);
        }
        setReady(true);
      })
      .catch((exc: unknown) => {
        if (!cancelled) setError(errorText(exc));
      });
    return () => {
      cancelled = true;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !chartRef.current) return;
    try {
      chartRef.current.setOption(buildChartOption(spec, theme), { notMerge: true });
      setError(null);
    } catch (exc) {
      setError(errorText(exc));
    }
  }, [ready, spec, theme]);

  return { containerRef, chartRef, ready, error, setError };
}

/** 图标按钮触发下载当前 ECharts 实例为 PNG。 */
function useChartDownload(
  chartRef: RefObject<ChartHandle | null>,
  spec: ChartSpec,
  theme: Theme,
  ready: boolean,
  onError: (message: string) => void,
): { downloading: boolean; downloadPng: () => void } {
  const [downloading, setDownloading] = useState(false);
  const downloadPng = () => {
    const chart = chartRef.current;
    if (!chart) return;
    setDownloading(true);
    try {
      const url = chart.getDataURL({
        type: "png",
        pixelRatio: 2,
        backgroundColor: theme === "dark" ? "#111A2B" : "#FFFFFF",
      });
      const link = document.createElement("a");
      link.href = url;
      link.download = `${(spec.title || CHART_TYPE_LABEL[spec.type] || "chart").replace(/[\\/:*?"<>|]/g, "_")}.png`;
      link.click();
    } catch {
      onError("导出图片失败");
    } finally {
      setDownloading(false);
    }
  };
  return { downloading: downloading && ready, downloadPng };
}

/** 图表放大弹窗：Radix Dialog 居中展示，Esc/遮罩关闭，图表在弹窗内自适应。 */
function EChartsZoomDialog({ spec, onClose }: { spec: ChartSpec; onClose: () => void }) {
  const { theme } = useTheme();
  const { containerRef, chartRef, ready, error, setError } = useChartInstance(spec, theme);
  const { downloading, downloadPng } = useChartDownload(chartRef, spec, theme, ready, setError);
  const source = JSON.stringify(spec, null, 2);
  const title = spec.title || `${CHART_TYPE_LABEL[spec.type]}图表`;

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-dark-background/80 data-[state=open]:animate-overlay-in" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[86vh] w-[calc(100%-48px)] max-w-[1200px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-light-outline-variant bg-light-surface shadow-2xl focus:outline-none data-[state=open]:animate-modal-in dark:border-dark-outline-variant dark:bg-dark-surface"
        >
          <header className="flex shrink-0 items-center gap-gutter-sm border-b border-light-outline-variant px-gutter-md py-gutter-sm dark:border-dark-outline-variant">
            <Icon name="bar_chart" size={16} className="shrink-0 text-light-primary dark:text-dark-primary" />
            <Dialog.Title className="min-w-0 flex-1 truncate font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              {title}
            </Dialog.Title>
            <span className="hidden shrink-0 rounded border border-light-outline-variant bg-light-surface-container-low px-2 py-0.5 font-label text-label-xs text-light-outline sm:inline dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-outline">
              {CHART_TYPE_LABEL[spec.type]}
            </span>
            <CopyButton text={source} label="复制图表数据" />
            <Button
              variant="ghost"
              size="icon"
              onClick={downloadPng}
              disabled={!ready || downloading}
              aria-label="下载图表图片"
              title="下载 PNG"
            >
              <Icon name="download" size={15} />
            </Button>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭" title="关闭 (Esc)">
                <Icon name="close" size={16} />
              </Button>
            </Dialog.Close>
          </header>
          <div className="relative h-[58vh] max-h-[600px] min-h-[340px] p-gutter-lg">
            {error && (
              <div
                role="alert"
                className="absolute inset-x-0 top-0 z-10 border-b border-light-outline-variant bg-light-error/5 px-gutter-md py-gutter-sm font-body text-body-sm text-light-error-strong dark:border-dark-outline-variant dark:bg-dark-error/5 dark:text-dark-error"
              >
                图表渲染失败：{error}
              </div>
            )}
            {!ready && !error && (
              <div
                role="status"
                className="absolute inset-0 flex items-center justify-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                正在渲染图表…
              </div>
            )}
            <div
              ref={containerRef}
              className="h-full w-full"
              aria-label={spec.title || CHART_TYPE_LABEL[spec.type]}
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** 通用 ECharts 图表组件：按需懒加载、主题自适应、tooltip/图例/缩放/导出 PNG/弹窗放大。 */
export default function EChartsDiagram({ spec, heightClass = "h-[360px]" }: Props) {
  const { theme } = useTheme();
  const { containerRef, chartRef, ready, error, setError } = useChartInstance(spec, theme);
  const { downloading, downloadPng } = useChartDownload(chartRef, spec, theme, ready, setError);
  const [zoomed, setZoomed] = useState(false);
  const source = JSON.stringify(spec, null, 2);

  return (
    <>
      <figure className="chart-block my-gutter-md overflow-hidden rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
        <figcaption className="flex items-center gap-1.5 border-b border-light-outline-variant px-gutter-sm py-1.5 dark:border-dark-outline-variant">
          <Icon name="bar_chart" size={16} className="shrink-0 text-light-primary dark:text-dark-primary" />
          <span className="min-w-0 flex-1 truncate font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
            {CHART_TYPE_LABEL[spec.type]}
          </span>
          <CopyButton text={source} label="复制图表数据" />
          <Button
            variant="ghost"
            size="icon"
            onClick={downloadPng}
            disabled={!ready || downloading}
            aria-label="下载图表图片"
            title="下载 PNG"
            className="shrink-0 text-light-outline dark:text-dark-outline"
          >
            <Icon name="download" size={15} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setZoomed(true)}
            aria-label="放大查看图表"
            title="放大查看图表"
            className="shrink-0 text-light-outline dark:text-dark-outline"
          >
            <Icon name="open_in_full" size={15} />
          </Button>
        </figcaption>
        {error && (
          <div role="alert" className="border-b border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-light-error-strong dark:border-dark-outline-variant dark:text-dark-error">
            图表渲染失败：{error}
          </div>
        )}
        <div className="relative px-3 pb-3 pt-1">
          {!ready && !error && (
            <div role="status" className="absolute inset-0 flex items-center justify-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              正在渲染图表…
            </div>
          )}
          <div ref={containerRef} className={`${heightClass} w-full`} aria-label={spec.title || CHART_TYPE_LABEL[spec.type]} />
        </div>
      </figure>
      {zoomed && <EChartsZoomDialog spec={spec} onClose={() => setZoomed(false)} />}
    </>
  );
}
