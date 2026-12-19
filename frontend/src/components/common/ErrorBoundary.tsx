import { Component, type ErrorInfo, type ReactNode } from "react";
import Button from "../ui/button";

type FallbackRenderer = (error: Error, reset: () => void) => ReactNode;

type Props = {
  children: ReactNode;
  /** 自定义降级内容；函数形式可拿到错误与重置方法 */
  fallback?: ReactNode | FallbackRenderer;
  /** 变化时自动清除错误并重新挂载子树（如切换知识页/重新生成） */
  resetKey?: string | number | null;
  /** 降级卡片标题 */
  title?: string;
  className?: string;
};

type State = {
  error: Error | null;
};

function normalizeError(value: unknown): Error {
  if (value instanceof Error) return value;
  return new Error(typeof value === "string" ? value : "未知渲染错误");
}

function shortMessage(error: Error): string {
  const firstLine = (error.message || "").split("\n").find((line) => line.trim());
  return (firstLine || "未知渲染错误").trim().slice(0, 180);
}

/** 通用 React 错误边界：兜住渲染/生命周期异常，避免局部错误拖垮整页。 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: normalizeError(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // 仅输出到控制台，便于排查；不把堆栈写入界面或上报接口
    console.error("[ErrorBoundary]", normalizeError(error), info.componentStack);
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  private reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { fallback, title = "此部分渲染失败", className = "" } = this.props;
    if (typeof fallback === "function") return fallback(error, this.reset);
    if (fallback !== undefined) return fallback;
    return (
      <div
        role="alert"
        className={`my-gutter-md flex items-start justify-between gap-3 rounded-md border border-light-error/40 bg-light-error/5 px-gutter-md py-gutter-sm dark:border-dark-error/40 dark:bg-dark-error/5 ${className}`}
      >
        <div className="min-w-0">
          <p className="font-label text-label-md text-light-error-strong dark:text-dark-error">{title}</p>
          <p className="mt-0.5 break-words font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {shortMessage(error)}
          </p>
        </div>
        <Button variant="secondary" size="xs" onClick={this.reset} className="shrink-0">
          重试渲染
        </Button>
      </div>
    );
  }
}
