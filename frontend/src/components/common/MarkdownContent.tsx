import { memo } from "react";
import type { Pluggable } from "unified";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { FileRef } from "../../lib/files";
import { chartSource, codeBlockInfo, linkifyFiles, mermaidSource, promoteDisplayMath, remarkHeadingIds, sameFiles } from "../../lib/markdown";
import { splitChartPlaceholders, type ChartSpec } from "../../lib/chartSpec";
import FileChip from "../chat/FileChip";
import ChartBlock from "./ChartBlock";
import ChartErrorCard, { type ChartFailure } from "./ChartErrorCard";
import EChartsDiagram from "./EChartsDiagram";
import ErrorBoundary from "./ErrorBoundary";
import MermaidDiagram from "./MermaidDiagram";
import CodeBlock from "./CodeBlock";

type Props = {
  content: string;
  /** 当前消息里的文件：把正文中已知路径替换为可点击文件 chip */
  files?: FileRef[];
  /** 流式尾块尚未写完：Mermaid 先显示源码，等回答结束再渲染成图 */
  deferDiagrams?: boolean;
  /** 正文 [[chart:<id>]] 占位符对应的 ChartSpec（来自当前消息的 render_chart 工具结果） */
  chartSpecs?: Record<string, ChartSpec>;
  /** 占位符对应图表的解析错误，命中时直接展示错误卡片而不是“生成中” */
  chartFailures?: Record<string, ChartFailure>;
  /** 会话内允许图表错误卡片通过隐藏上下文让模型重试 */
  allowChartRetry?: boolean;
};

const FILE_LINK_PREFIX = "#onefold-file-";

/** 统一 Markdown 渲染：GFM + KaTeX + Mermaid + onefold-chart；对话与上下文面板共用。 */
function MarkdownBody({ content, files, deferDiagrams = false, allowChartRetry = false }: Props) {
  const hasFiles = Boolean(files && files.length > 0);
  const fileMap = new Map((files ?? []).map((file) => [file.id, file]));
  const components: Components = {
    // mermaid 围栏提升成图表；普通代码块走高亮 + 行号；公式块保持默认渲染
    pre({ node, children, ...props }) {
      const source = mermaidSource(node);
      if (source !== null) return <MermaidDiagram code={source} defer={deferDiagrams} />;
      const chart = chartSource(node);
      if (chart !== null) return <ChartBlock source={chart} defer={deferDiagrams} allowRetry={allowChartRetry} />;
      const info = codeBlockInfo(node);
      if (!info) return <pre {...props}>{children}</pre>;
      return <CodeBlock language={info.language} code={info.code} />;
    },
  };
  if (hasFiles) {
    components.a = ({ href, children, node: _node, ...props }) => {
      if (href?.startsWith(FILE_LINK_PREFIX)) {
        const id = decodeURIComponent(href.slice(FILE_LINK_PREFIX.length));
        const file = fileMap.get(id);
        if (file) return <FileChip file={file} />;
      }
      return (
        <a href={href} {...props}>
          {children}
        </a>
      );
    };
  }
  const remarkPlugins: Pluggable[] = [
    [remarkGfm, { singleTilde: false }],
    remarkMath,
    [promoteDisplayMath, { source: content }],
    remarkHeadingIds,
  ];
  if (hasFiles) {
    remarkPlugins.push([linkifyFiles, { files: files ?? [] }] as Pluggable);
  }
  // singleTilde:false —— 否则「5~12℃」这类区间会被 GFM 当成删除线吞掉
  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
      components={components}
    >
      {content}
    </ReactMarkdown>
  );
}

/** 顶层 Markdown：支持把 [[chart:id]] 占位符渲染成工具结果里的图表。 */
function MarkdownContentView(props: Props) {
  const { content, chartSpecs, chartFailures, files, deferDiagrams = false, allowChartRetry = false } = props;
  if (!chartSpecs || !content.includes("[[chart:")) {
    return <MarkdownBody {...props} />;
  }
  const segments = splitChartPlaceholders(content);
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.kind === "markdown") {
          if (!segment.content.trim()) return null;
          return (
            <MarkdownBody
              key={`md-${index}`}
              content={segment.content}
              files={files}
              deferDiagrams={deferDiagrams}
              allowChartRetry={allowChartRetry}
            />
          );
        }
        const spec = chartSpecs[segment.chartId];
        if (!spec) {
          const failure = chartFailures?.[segment.chartId];
          if (failure) {
            return (
              <ChartErrorCard
                key={`chart-error-${segment.chartId}-${index}`}
                {...failure}
                allowRetry={allowChartRetry}
                hideDetails={allowChartRetry}
              />
            );
          }
          return (
            <div
              key={`chart-missing-${segment.chartId}-${index}`}
              role="status"
              className="my-gutter-md rounded-md border border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface-variant dark:border-dark-outline-variant dark:text-dark-on-surface-variant"
            >
              图表生成中或数据不可用（{segment.chartId}）
            </div>
          );
        }
        return (
          <ErrorBoundary key={`chart-${segment.chartId}-${index}`} resetKey={`${segment.chartId}:${index}`} title="图表渲染失败">
            <EChartsDiagram spec={spec} />
          </ErrorBoundary>
        );
      })}
    </>
  );
}

function MarkdownWithBoundary(props: Props) {
  return (
    <ErrorBoundary resetKey={props.content} title="内容渲染失败">
      <MarkdownContentView {...props} />
    </ErrorBoundary>
  );
}

/** 内容与文件引用未变化时跳过整篇 Markdown 重解析。 */
export default memo(
  MarkdownWithBoundary,
  (prev, next) =>
    prev.content === next.content &&
    prev.deferDiagrams === next.deferDiagrams &&
    prev.chartSpecs === next.chartSpecs &&
    prev.chartFailures === next.chartFailures &&
    prev.allowChartRetry === next.allowChartRetry &&
    sameFiles(prev.files, next.files),
);
