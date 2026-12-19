import { validateChartSpecJson } from "../../lib/chartSpec";
import ChartErrorCard from "./ChartErrorCard";
import EChartsDiagram from "./EChartsDiagram";
import ErrorBoundary from "./ErrorBoundary";

type Props = {
  source: string;
  defer?: boolean;
  /** 会话内允许把错误明细隐藏回传给模型重试 */
  allowRetry?: boolean;
};

/** 知识页 Markdown 中的 onefold-chart 围栏：校验懒解析后交给 ECharts 渲染。 */
export default function ChartBlock({ source, defer = false, allowRetry = false }: Props) {
  if (defer) {
    return (
      <pre className="mermaid-deferred">
        <code className="language-onefold-chart">{source}</code>
      </pre>
    );
  }
  const result = validateChartSpecJson(source);
  if (!result.ok) {
    return (
      <ChartErrorCard
        error={result.error}
        raw={source}
        allowRetry={allowRetry}
        hideDetails={allowRetry}
      />
    );
  }
  return (
    <ErrorBoundary resetKey={source} title="图表渲染失败">
      <EChartsDiagram spec={result.spec} />
    </ErrorBoundary>
  );
}
