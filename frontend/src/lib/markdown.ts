import type { FileRef } from "./files";

type MdNode = {
  type: string;
  value?: string;
  url?: string;
  meta?: null;
  data?: { hName?: string; hChildren?: unknown[]; hProperties?: Record<string, unknown> };
  children?: MdNode[];
  position?: { start: { offset?: number }; end?: { offset?: number } };
};

type HastNode = {
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
};

/** remark-math 只把「$$ 独占多行」识别为块公式；这里把单行 $$...$$ 也提升为块公式。 */
export const promoteDisplayMath = (options: { source: string }) => (tree: unknown) => {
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

function headingText(node: MdNode): string {
  if (typeof node.value === "string") return node.value;
  return (node.children ?? []).map(headingText).join("");
}

function headingSlug(text: string): string {
  const value = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w\u4e00-\u9fff-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return value || "section";
}

/** 给 Markdown 标题注入稳定 id，供文档大纲锚点跳转使用。 */
export const remarkHeadingIds = () => (tree: unknown) => {
  const used = new Map<string, number>();
  const walk = (node: MdNode) => {
    if (node.type === "heading") {
      const base = headingSlug(headingText(node));
      const count = used.get(base) ?? 0;
      used.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count + 1}`;
      node.data = {
        ...(node.data ?? {}),
        hProperties: { ...(node.data?.hProperties ?? {}), id },
      };
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(tree as MdNode);
};

/** 把普通文本里已知文件路径/唯一文件名替换成内部链接节点，交给 React 渲染 FileChip。 */
export const linkifyFiles = (options: { files: FileRef[] }) => (tree: unknown) => {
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

export function sameFiles(a?: FileRef[], b?: FileRef[]): boolean {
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

function classNameList(properties: Record<string, unknown> | undefined): string[] {
  const className = properties?.className;
  return Array.isArray(className)
    ? className
    : typeof className === "string"
      ? className.split(/\s+/)
      : [];
}

/** 从 <pre> 的 hast 节点里取出 mermaid 代码块的源码；不是 mermaid 围栏则返回 null。 */
export function mermaidSource(node: unknown): string | null {
  const element = node as HastNode | undefined;
  const code = element?.children?.find((child) => child.tagName === "code");
  if (!code) return null;
  if (!classNameList(code.properties).includes("language-mermaid")) return null;
  return (code.children ?? []).map((child) => child.value ?? "").join("").replace(/\n$/, "");
}

/** 从 <pre> 的 hast 节点里取出 onefold-chart 知识页图表块源码。 */
export function chartSource(node: unknown): string | null {
  const element = node as HastNode | undefined;
  const code = element?.children?.find((child) => child.tagName === "code");
  if (!code) return null;
  if (!classNameList(code.properties).includes("language-onefold-chart")) return null;
  return (code.children ?? []).map((child) => child.value ?? "").join("").replace(/\n$/, "");
}

/**
 * 取出普通代码块的语言与源码；mermaid、公式块等交给专门分支，返回 null。
 * 公式块经 rehype 改写后子节点是元素而非纯文本，这里一并排除避免被当成源码重排。
 */
export function codeBlockInfo(node: unknown): { language: string | null; code: string } | null {
  const element = node as HastNode | undefined;
  const code = element?.children?.find((child) => child.tagName === "code");
  if (!code) return null;
  const classes = classNameList(code.properties);
  if (classes.includes("language-mermaid") || classes.includes("language-math") || classes.includes("language-onefold-chart")) return null;
  const children = code.children ?? [];
  if (children.some((child) => child.tagName)) return null;
  const langClass = classes.find((name) => name.startsWith("language-"));
  return {
    language: langClass ? langClass.slice("language-".length) : null,
    code: children.map((child) => child.value ?? "").join("").replace(/\n$/, ""),
  };
}
