import { buildChartRetryContext, dispatchChatContinue } from "../../lib/modelContext";
import Button from "../ui/button";
import CopyButton from "./CopyButton";
import Icon from "../ui/Icon";

/** 单张图表失败信息：会话内用于占位符定位，知识页内用于错误卡片展示 */
export type ChartFailure = {
  chartId?: string;
  title?: string;
  error: string;
  /** 原始 spec 对象或字符串片段，回传给模型重试 */
  spec?: unknown;
  raw?: string;
};

type Props = {
  title?: string;
  error?: string;
  errors?: string[];
  chartId?: string;
  spec?: unknown;
  raw?: string;
  /** 会话内开启：展示“重试生成”并把错误明细通过隐藏参数回传给模型 */
  allowRetry?: boolean;
  /** 会话内隐藏技术错误明细，用户只看到语义化的重试入口 */
  hideDetails?: boolean;
};

/** 图表错误卡片：统一承接解析失败、工具校验失败与渲染错误的重试入口。 */
export default function ChartErrorCard({
  title = "",
  error = "",
  errors = [],
  chartId,
  spec,
  raw,
  allowRetry = false,
  hideDetails = false,
}: Props) {
  const detail = (error || errors.join("；") || "图表数据格式异常").slice(0, 500);
  const displayTitle = (title || "未命名图表").trim().slice(0, 80);
  const handleRetry = () => {
    dispatchChatContinue({
      message: `重试图表《${displayTitle}》`,
      modelContext: [buildChartRetryContext({ chartId, title: displayTitle, error: detail, spec, raw })],
    });
  };

  return (
    <div className="my-gutter-md overflow-hidden rounded-md border border-light-error/40 dark:border-dark-error/40">
      <div
        role="alert"
        className="flex flex-wrap items-center gap-2 border-b border-light-error/30 bg-light-error/5 px-gutter-md py-gutter-sm dark:border-dark-error/30 dark:bg-dark-error/5"
      >
        <Icon name="error" size={16} className="shrink-0 text-light-error-strong dark:text-dark-error" />
        <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-error-strong dark:text-dark-error">
          {hideDetails ? "图表生成失败" : "图表数据格式异常"}
          {title ? `：${displayTitle}` : ""}
        </span>
        {allowRetry && (
          <Button variant="secondary" size="xs" onClick={handleRetry} className="shrink-0">
            <Icon name="refresh" size={14} />
            重试生成
          </Button>
        )}
        {!hideDetails && <CopyButton text={detail} label="复制错误信息" />}
      </div>
      {hideDetails ? (
        <p className="px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          已记录失败原因，点击“重试生成”后 Agent 会自动修正并重新绘制图表。
        </p>
      ) : (
        <div className="flex flex-col gap-gutter-sm p-gutter-md">
          <pre className="whitespace-pre-wrap break-words font-mono text-mono-sm text-light-error-strong dark:text-dark-error">
            {detail}
          </pre>
          {raw && (
            <pre className="max-h-[360px] overflow-auto rounded-sm bg-light-surface p-gutter-sm font-mono text-mono-sm text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface">
              <code>{raw}</code>
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
