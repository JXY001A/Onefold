import { memo, useMemo } from "react";
import type { FileRef } from "../../lib/files";
import MarkdownContent from "./MarkdownContent";
import type { ChartFailure } from "./ChartErrorCard";
import type { ChartSpec } from "../../lib/chartSpec";

const FENCE_RE = /^\s*(`{3,}|~{3,})/;

/** 按顶层空行切分 Markdown 块，代码围栏与 $$ 块内不切分。 */
export function splitMarkdownBlocks(content: string): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let fence: string | null = null;
  let inMath = false;

  const flush = () => {
    if (!current.length) return;
    const block = current.join("\n");
    if (block.trim()) blocks.push(block);
    current = [];
  };

  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (fence) {
      current.push(line);
      if (trimmed.startsWith(fence)) fence = null;
      continue;
    }
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      fence = fenceMatch[1];
      current.push(line);
      continue;
    }
    if (trimmed === "$$") {
      inMath = !inMath;
      current.push(line);
      continue;
    }
    if (!inMath && trimmed === "") {
      flush();
      continue;
    }
    current.push(line);
  }
  flush();
  return blocks.length ? blocks : [""];
}

/** 流式尾块补齐未闭合围栏/公式，避免半截语法造成布局跳动。 */
export function completeStreamingMarkdown(tail: string): string {
  let text = tail;
  const fences = (text.match(/^\s*(`{3,}|~{3,})/gm) ?? []).length;
  if (fences % 2 === 1) text += "\n```";
  const displayMath = (text.match(/\$\$/g) ?? []).length;
  if (displayMath % 2 === 1) text += "\n$$";
  return text;
}

type Props = {
  content: string;
  files?: FileRef[];
  chartSpecs?: Record<string, ChartSpec>;
  chartFailures?: Record<string, ChartFailure>;
  allowChartRetry?: boolean;
};

/** 流式 Markdown：稳定块缓存渲染，只重解析最后一个尾块。 */
const StreamingMarkdown = memo(function StreamingMarkdown({
  content,
  files,
  chartSpecs,
  chartFailures,
  allowChartRetry = false,
}: Props) {
  const blocks = useMemo(() => splitMarkdownBlocks(content), [content]);
  const tail = blocks[blocks.length - 1] ?? "";
  const stable = blocks.slice(0, -1);
  const safeTail = useMemo(() => completeStreamingMarkdown(tail), [tail]);
  return (
    <>
      {stable.map((block, index) => (
        <MarkdownContent
          key={`block-${index}`}
          content={block}
          files={files}
          chartSpecs={chartSpecs}
          chartFailures={chartFailures}
          allowChartRetry={allowChartRetry}
        />
      ))}
      {/* 尾块在流式阶段可能还是半张图，先按源码显示，回答结束后再整体渲染 */}
      <MarkdownContent
        content={safeTail}
        files={files}
        deferDiagrams
        chartSpecs={chartSpecs}
        chartFailures={chartFailures}
        allowChartRetry={allowChartRetry}
      />
    </>
  );
});

export default StreamingMarkdown;
