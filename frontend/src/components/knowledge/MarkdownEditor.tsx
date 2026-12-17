import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

type Props = {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
};

/** 使用 Onefold 主题变量的 CodeMirror 深色主题，避免编辑器与系统配色割裂。 */
const editorTheme = EditorView.theme(
  {
    "&": { backgroundColor: "transparent", color: "var(--of-fg)", height: "100%" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: '"IBM Plex Mono", "SFMono-Regular", Menlo, monospace',
      fontSize: "13px",
      lineHeight: "1.7",
      overflow: "auto",
    },
    ".cm-content": { padding: "16px 0", caretColor: "var(--of-primary)" },
    ".cm-line": { padding: "0 16px" },
    ".cm-gutters": {
      backgroundColor: "transparent",
      border: "none",
      color: "var(--of-outline)",
      paddingLeft: "8px",
    },
    ".cm-lineNumbers .cm-gutterElement": { minWidth: "28px", paddingRight: "6px" },
    ".cm-activeLine": { backgroundColor: "var(--of-container)" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--of-variant)" },
    ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
      backgroundColor: "var(--of-primary-container)",
    },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--of-primary)" },
    ".cm-matchingBracket": { backgroundColor: "var(--of-container-high)", outline: "none" },
    ".cm-foldPlaceholder": {
      backgroundColor: "var(--of-surface)",
      border: "1px solid var(--of-outline)",
      color: "var(--of-variant)",
    },
    ".cm-tooltip": {
      backgroundColor: "var(--of-surface)",
      border: "1px solid var(--of-outline)",
      color: "var(--of-fg)",
    },
  },
  { dark: true },
);

const markdownHighlight = HighlightStyle.define([
  { tag: [tags.heading1, tags.heading2, tags.heading3, tags.heading4, tags.heading5, tags.heading6], color: "var(--of-fg)", fontWeight: "600" },
  { tag: tags.strong, fontWeight: "600", color: "var(--of-fg)" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.link, tags.url], color: "var(--of-primary)" },
  { tag: tags.monospace, color: "var(--of-primary)", fontFamily: '"IBM Plex Mono", monospace' },
  { tag: [tags.quote, tags.comment], color: "var(--of-variant)", fontStyle: "italic" },
  { tag: [tags.meta, tags.processingInstruction], color: "var(--of-variant)" },
]);

/** 轻量 Markdown 编辑器：CodeMirror 6 + 系统主题变量，用于知识页内联编辑。 */
export default function MarkdownEditor({ value, onChange, ariaLabel = "Markdown 正文", placeholder, className }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          markdown(),
          EditorView.lineWrapping,
          editorTheme,
          syntaxHighlighting(markdownHighlight),
          EditorView.contentAttributes.of({ "aria-label": ariaLabel }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
        ],
      }),
      parent: host,
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 仅在挂载时创建编辑器；外部 value 变化由下方同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  return (
    <div className={`relative h-full min-h-0 w-full overflow-hidden ${className ?? ""}`}>
      <div ref={hostRef} className="h-full min-h-[240px] w-full [&_.cm-editor]:h-full" />
      {value.length === 0 && placeholder && (
        <span className="pointer-events-none absolute left-12 top-4 font-mono text-[13px] text-light-outline dark:text-dark-outline">
          {placeholder}
        </span>
      )}
    </div>
  );
}
