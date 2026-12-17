import { memo } from "react";
import type { Pluggable } from "unified";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { FileRef } from "../../lib/files";
import { linkifyFiles, mermaidSource, promoteDisplayMath, sameFiles } from "../../lib/markdown";
import FileChip from "../chat/FileChip";
import MermaidDiagram from "./MermaidDiagram";

type Props = {
  content: string;
  /** 当前消息里的文件：把正文中已知路径替换为可点击文件 chip */
  files?: FileRef[];
  /** 流式尾块尚未写完：Mermaid 先显示源码，等回答结束再渲染成图 */
  deferDiagrams?: boolean;
};

const FILE_LINK_PREFIX = "#onefold-file-";

/** 统一 Markdown 渲染：GFM + KaTeX + Mermaid；对话与上下文面板共用。 */
function MarkdownContentView({ content, files, deferDiagrams = false }: Props) {
  const hasFiles = Boolean(files && files.length > 0);
  const fileMap = new Map((files ?? []).map((file) => [file.id, file]));
  const components: Components = {
    // mermaid 围栏提升成图表；其余 pre 保持默认代码块
    pre({ node, children, ...props }) {
      const source = mermaidSource(node);
      if (source !== null) return <MermaidDiagram code={source} defer={deferDiagrams} />;
      return <pre {...props}>{children}</pre>;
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

/** 内容与文件引用未变化时跳过整篇 Markdown 重解析。 */
export default memo(
  MarkdownContentView,
  (prev, next) =>
    prev.content === next.content &&
    prev.deferDiagrams === next.deferDiagrams &&
    sameFiles(prev.files, next.files),
);
