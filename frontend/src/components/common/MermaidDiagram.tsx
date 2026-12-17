import { useEffect, useId, useState } from "react";
import { useTheme } from "../../context/ThemeContext";
import { renderMermaid, type MermaidRenderResult } from "../../lib/mermaid";
import {
  DEFAULT_MERMAID_PRESET,
  mermaidThemeVars,
  type MermaidThemePreset,
} from "../../lib/mermaidTheme";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import CopyButton from "./CopyButton";
import MermaidZoom from "./MermaidZoom";

type Props = {
  code: string;
  defer?: boolean;
  /** 配色预设；后续主题设置面板可直接传入，默认使用设计稿的马卡龙色板 */
  preset?: MermaidThemePreset;
};

type RenderState =
  | { kind: "loading" }
  | { kind: "ready"; result: MermaidRenderResult }
  | { kind: "error"; message: string };

function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split("\n").find((line) => line.trim())?.trim().slice(0, 240) || "语法无法解析";
}

/** Mermaid 代码块：首次出现时懒加载 mermaid；失败或流式未完成时退回源码。 */
export default function MermaidDiagram({ code, defer = false, preset = DEFAULT_MERMAID_PRESET }: Props) {
  const { theme } = useTheme();
  const reactId = useId();
  const renderId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [state, setState] = useState<RenderState>({ kind: "loading" });
  const [showSource, setShowSource] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const themeVars = mermaidThemeVars(theme, preset);

  useEffect(() => {
    if (defer) return;
    let cancelled = false;
    setState({ kind: "loading" });
    renderMermaid(code, renderId, theme, preset)
      .then((result) => {
        if (!cancelled) setState({ kind: "ready", result });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ kind: "error", message: firstLine(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [code, renderId, theme, preset, defer]);

  if (defer) {
    return (
      <pre className="mermaid-deferred">
        <code className="language-mermaid">{code}</code>
      </pre>
    );
  }

  const ready = state.kind === "ready";
  const showCode = showSource || state.kind === "error";
  return (
    <figure
      className="mermaid-block my-gutter-md overflow-hidden rounded-md border"
      style={themeVars}
      data-mermaid-theme={theme}
      data-mermaid-preset={preset}
    >
      <figcaption className="mermaid-header flex items-center gap-gutter-xs px-gutter-sm py-1.5">
        <span className="flex min-w-0 items-center gap-gutter-xs font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
          <Icon name="schema" size={16} />
          <span className="truncate">Mermaid 图表</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-gutter-xs">
          {ready && (
            <Button variant="ghost" size="xs" onClick={() => setShowSource((value) => !value)}>
              {showSource ? "查看图表" : "查看源码"}
            </Button>
          )}
          <CopyButton text={code} label="复制 Mermaid 源码" />
          {ready && (
            <Button variant="ghost" size="icon" aria-label="全屏查看" title="全屏查看" onClick={() => setZoomed(true)}>
              <Icon name="fullscreen" size={16} />
            </Button>
          )}
        </span>
      </figcaption>
      {state.kind === "loading" && (
        <div role="status" className="px-gutter-md py-gutter-md font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          正在渲染图表…
        </div>
      )}
      {state.kind === "error" && (
        <div
          role="alert"
          title={state.message}
          className="border-b border-light-outline-variant px-gutter-md py-gutter-sm font-body text-body-sm text-light-error-strong dark:border-dark-outline-variant dark:text-dark-error"
        >
          图表渲染失败，已显示源码：{state.message}
        </div>
      )}
      {ready && !showSource && !zoomed && (
        <div
          className="mermaid-canvas mermaid-stage max-h-[560px] overflow-auto px-gutter-sm py-gutter-md"
          dangerouslySetInnerHTML={{ __html: state.result.svg }}
        />
      )}
      {showCode && (
        <pre className="mermaid-source">
          <code>{code}</code>
        </pre>
      )}
      {zoomed && ready && (
        <MermaidZoom
          svg={state.result.svg}
          code={code}
          width={state.result.width}
          height={state.result.height}
          themeVars={themeVars}
          onClose={() => setZoomed(false)}
        />
      )}
    </figure>
  );
}
