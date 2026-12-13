import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

type Props = { content: string };

type MdNode = {
  type: string;
  value?: string;
  meta?: null;
  data?: { hName?: string; hChildren?: unknown[] };
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
};

/** remark-math 只把「$$ 独占多行」识别为块公式；这里把单行 $$...$$ 也提升为块公式。 */
const promoteDisplayMath = (options: { source: string }) => (tree: unknown) => {
  const walk = (node: MdNode) => {
    if (node.type === "paragraph" && node.children?.length === 1) {
      const child = node.children[0];
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (child.type === "inlineMath" && start != null && end != null) {
        const raw = options.source.slice(start, end).trim();
        if (raw.startsWith("$$") && raw.endsWith("$$")) {
          const value = child.value ?? "";
          node.type = "math";
          node.value = value;
          node.meta = null;
          node.data = {
            hName: "pre",
            hChildren: [{
              type: "element",
              tagName: "code",
              properties: { className: ["language-math", "math-display"] },
              children: [{ type: "text", value }],
            }],
          };
          node.children = [];
          return;
        }
      }
    }
    for (const item of node.children ?? []) walk(item);
  };
  walk(tree as MdNode);
};

/** 统一 Markdown 渲染：GFM + KaTeX；对话与上下文面板共用。 */
export default function MarkdownContent({ content }: Props) {
  // singleTilde:false —— 否则「5~12℃」这类区间会被 GFM 当成删除线吞掉
  return (
    <ReactMarkdown
      remarkPlugins={[
        [remarkGfm, { singleTilde: false }],
        remarkMath,
        [promoteDisplayMath, { source: content }],
      ]}
      rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
    >
      {content}
    </ReactMarkdown>
  );
}
