import type { MermaidConfig } from "mermaid";

export type MermaidTheme = "dark" | "light";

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

/** 从当前主题的 CSS 变量取色，让图表融入全站的亮 / 暗配色。 */
function themeConfig(theme: MermaidTheme): MermaidConfig {
  const styles = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  const surface = token("--of-surface", theme === "dark" ? "#111a2b" : "#ffffff");
  const container = token("--of-container", theme === "dark" ? "#152036" : "#f0f2ee");
  const containerHigh = token("--of-container-high", theme === "dark" ? "#1c2a45" : "#e9ede7");
  const foreground = token("--of-fg", theme === "dark" ? "#f1f5ff" : "#202522");
  const variant = token("--of-variant", theme === "dark" ? "#a3aec4" : "#5c655e");
  const outline = token("--of-outline", theme === "dark" ? "#1e2c47" : "#e5e9e3");
  const primary = token("--of-primary", "#668fff");
  return {
    theme: theme === "dark" ? "classic-dark" : "base",
    fontFamily: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
    themeVariables: {
      darkMode: theme === "dark",
      background: surface,
      primaryColor: containerHigh,
      primaryTextColor: foreground,
      primaryBorderColor: primary,
      secondaryColor: container,
      secondaryTextColor: foreground,
      secondaryBorderColor: outline,
      tertiaryColor: surface,
      tertiaryTextColor: foreground,
      tertiaryBorderColor: outline,
      mainBkg: containerHigh,
      nodeBorder: primary,
      lineColor: variant,
      textColor: foreground,
      titleColor: foreground,
      clusterBkg: container,
      clusterBorder: outline,
      edgeLabelBackground: surface,
      // 时序图相关变量
      actorBkg: containerHigh,
      actorBorder: primary,
      actorTextColor: foreground,
      actorLineColor: variant,
      signalColor: variant,
      signalTextColor: foreground,
      labelBoxBkgColor: container,
      labelBoxBorderColor: outline,
      labelTextColor: foreground,
      loopTextColor: foreground,
      noteBkgColor: container,
      noteBorderColor: outline,
      noteTextColor: foreground,
      activationBkgColor: container,
      activationBorderColor: primary,
      sequenceNumberColor: surface,
    },
  };
}

export function renderMermaid(code: string, id: string, theme: MermaidTheme): Promise<MermaidRenderResult> {
  const run = async (): Promise<MermaidRenderResult> => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      ...themeConfig(theme),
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
