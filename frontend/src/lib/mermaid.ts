import {
  buildMermaidConfig,
  DEFAULT_MERMAID_PRESET,
  type MermaidTheme,
  type MermaidThemePreset,
} from "./mermaidTheme";

export type { MermaidTheme, MermaidThemePreset } from "./mermaidTheme";

export type MermaidRenderResult = {
  svg: string;
  width: number;
  height: number;
};

type MermaidApi = typeof import("mermaid").default;

let loader: Promise<MermaidApi> | null = null;
// Mermaid 的 initialize / 内部缓存是模块级全局状态，同一页多个图要串行渲染，避免互相覆盖配置
let queue: Promise<unknown> = Promise.resolve();

async function loadMermaid(): Promise<MermaidApi> {
  if (!loader) {
    loader = import("mermaid").then((module) => module.default);
    loader.catch(() => {
      // 懒加载失败后允许下一次渲染重试
      loader = null;
    });
  }
  return loader;
}

export function renderMermaid(
  code: string,
  id: string,
  theme: MermaidTheme,
  preset: MermaidThemePreset = DEFAULT_MERMAID_PRESET,
): Promise<MermaidRenderResult> {
  const run = async (): Promise<MermaidRenderResult> => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      ...buildMermaidConfig(theme, preset),
    });
    const result = await mermaid.render(id, code);
    return { svg: result.svg, width: result.width, height: result.height };
  };
  const pending = queue.then(run, run);
  queue = pending.then(
    () => undefined,
    () => undefined,
  );
  return pending;
}
