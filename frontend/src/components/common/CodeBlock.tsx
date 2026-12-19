import { useMemo, type ReactNode } from "react";
import * as Prism from "prismjs";
// 语言组件按依赖顺序引入：typescript 依赖 javascript，tsx 依赖 jsx + typescript
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-python";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-git";

/** 围栏语言名（含常见别名）到 Prism 语言键的映射；react 围栏约定按 JSX 高亮。 */
const LANGUAGE_ALIASES: Record<string, string> = {
  html: "markup",
  xml: "markup",
  svg: "markup",
  css: "css",
  js: "javascript",
  javascript: "javascript",
  jsx: "jsx",
  ts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  react: "jsx",
  python: "python",
  py: "python",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  git: "git",
};

type Props = {
  /** 围栏语言标识；未知或缺失时只展示纯文本 + 行号 */
  language: string | null;
  code: string;
};

/** 把 Prism token 树转成 React 节点，规避 dangerouslySetInnerHTML（内容来自外部文档）。 */
function renderToken(token: string | Prism.Token, key: string): ReactNode {
  if (typeof token === "string") return token;
  const alias = Array.isArray(token.alias) ? token.alias.join(" ") : token.alias;
  const children = Array.isArray(token.content)
    ? token.content.map((child, index) => renderToken(child, `${key}-${index}`))
    : renderToken(token.content, `${key}-0`);
  return (
    <span key={key} className={`token ${token.type}${alias ? ` ${alias}` : ""}`}>
      {children}
    </span>
  );
}

/** Markdown 代码块：语法高亮 + 行号；配色由 markdown.css 的 --of-code-* 变量适配亮暗主题。 */
export default function CodeBlock({ language, code }: Props) {
  const prismLanguage = language ? LANGUAGE_ALIASES[language.toLowerCase()] : undefined;
  const tokens = useMemo(() => {
    const grammar = prismLanguage ? Prism.languages[prismLanguage] : undefined;
    if (!grammar) return null;
    return Prism.tokenize(code, grammar);
  }, [code, prismLanguage]);

  const lineCount = code.split("\n").length;
  const lineNumbers = Array.from({ length: lineCount }, (_, index) => index + 1).join("\n");

  return (
    <div className="code-block" data-language={language ?? undefined}>
      <div className="code-block-scroll">
        <div className="code-block-gutter" aria-hidden="true">{lineNumbers}</div>
        <pre>
          <code className={prismLanguage ? `language-${prismLanguage}` : undefined}>
            {tokens ? tokens.map((token, index) => renderToken(token, String(index))) : code}
          </code>
        </pre>
      </div>
    </div>
  );
}
