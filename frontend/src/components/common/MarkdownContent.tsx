import { memo, type ComponentProps } from "react";
import type { Pluggable } from "unified";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { FileRef } from "../../lib/files";
import FileChip from "../chat/FileChip";

type Props = {
  content: string;
  /** 当前消息里的文件：把正文中已知路径替换为可点击文件 chip */
  files?: FileRef[];
};

type MdNode = {
  type: string;
  value?: string;
  url?: string;
  meta?: null;
  data?: { hName?: string; hChildren?: unknown[] };
  children?: MdNode[];
  position?: { start: { offset?: number }; end?: { offset?: number } };
};

/** remark-math 只把「$$ 独占多行」识别为块公式；这里把单行 $$...$$ 也提升为块公式。 */
const promoteDisplayMath = (options: { source: string }) => (tree: unknown) => {
  const walk = (node: MdNode) => {
    if (node.type === "paragraph" && node.children?.length === 1) {
      const child = node.children[0];
      const start = child.position?.start.offset;
      const end = child.position?.end?.offset;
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

const FILE_LINK_PREFIX = "#onefold-file-";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 把普通文本里已知文件路径/唯一文件名替换成内部链接节点，交给 React 渲染 FileChip。 */
const linkifyFiles = (options: { files: FileRef[] }) => (tree: unknown) => {
  const files = options.files ?? [];
  const nameCount = new Map<string, number>();
  for (const file of files) {
    nameCount.set(file.name, (nameCount.get(file.name) ?? 0) + 1);
  }
  const candidates = new Map<string, FileRef>();
  for (const file of files) {
    const values = new Set<string>();
    if (file.path) {
      values.add(file.path);
      values.add(file.path.replace(/^\//, ""));
      if (file.path.startsWith("/workspace/")) {
        values.add(`workspaces/${file.path.slice("/workspace/".length)}`);
      }
    }
    if (file.name && (nameCount.get(file.name) ?? 0) === 1) {
      values.add(file.name);
    }
    for (const value of values) {
      if (value.length >= 3) candidates.set(value, file);
    }
  }
  const keys = [...candidates.keys()].sort((a, b) => b.length - a.length);
  if (keys.length === 0) return;
  const pattern = new RegExp(keys.map(escapeRegExp).join("|"), "g");

  const walk = (node: MdNode) => {
    if (!node.children || node.type === "link") return;
    const next: MdNode[] = [];
    for (const child of node.children) {
      if (child.type === "inlineCode" && child.value) {
        const file = candidates.get(child.value.trim());
        if (file) {
          next.push({
            type: "link",
            url: `${FILE_LINK_PREFIX}${encodeURIComponent(file.id)}`,
            children: [{ type: "text", value: file.name }],
          });
          continue;
        }
      }
      if (child.type !== "text" || !child.value) {
        walk(child);
        next.push(child);
        continue;
      }
      const value = child.value;
      pattern.lastIndex = 0;
      let last = 0;
      let matched = false;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(value)) !== null) {
        matched = true;
        if (match.index > last) next.push({ type: "text", value: value.slice(last, match.index) });
        const file = candidates.get(match[0]);
        if (file) {
          next.push({
            type: "link",
            url: `${FILE_LINK_PREFIX}${encodeURIComponent(file.id)}`,
            children: [{ type: "text", value: file.name }],
          });
        } else {
          next.push({ type: "text", value: match[0] });
        }
        last = match.index + match[0].length;
      }
      if (!matched) {
        next.push(child);
      } else if (last < value.length) {
        next.push({ type: "text", value: value.slice(last) });
      }
    }
    node.children = next;
  };
  walk(tree as MdNode);
};

function sameFiles(a?: FileRef[], b?: FileRef[]): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((file, index) => {
    const other = b[index];
    return (
      file.id === other.id &&
      file.name === other.name &&
      file.preview_url === other.preview_url &&
      file.download_url === other.download_url
    );
  });
}

/** 统一 Markdown 渲染：GFM + KaTeX；对话与上下文面板共用。 */
function MarkdownContentView({ content, files }: Props) {
  const hasFiles = Boolean(files && files.length > 0);
  const fileMap = new Map((files ?? []).map((file) => [file.id, file]));
  const components = hasFiles
    ? {
        a: ({ href, children, ...props }: ComponentProps<"a">) => {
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
        },
      }
    : undefined;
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
  (prev, next) => prev.content === next.content && sameFiles(prev.files, next.files),
);
