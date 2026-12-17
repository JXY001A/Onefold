import type { CSSProperties } from "react";
import type { MermaidConfig } from "mermaid";

export type MermaidTheme = "dark" | "light";

/** 设计稿提供的三组配色预设；后续主题设置可据此生成切换项。 */
export const MERMAID_PRESET_ORDER = ["pastel", "ocean", "warm"] as const;
export type MermaidThemePreset = (typeof MERMAID_PRESET_ORDER)[number];
export const DEFAULT_MERMAID_PRESET: MermaidThemePreset = "pastel";

/** Stitch 设计稿「Mermaid 样式规范」中的 themeVariables 字段（ocean/warm 未覆盖的 secondary/tertiary 保持缺省）。 */
export type MermaidPresetVariables = {
  fontFamily: string;
  fontSize: string;
  background: string;
  mainBkg: string;
  nodeBorder: string;
  primaryColor: string;
  primaryTextColor: string;
  primaryBorderColor: string;
  lineColor: string;
  textColor: string;
  clusterBkg: string;
  clusterBorder: string;
  edgeLabelBackground: string;
  actorBkg: string;
  actorBorder: string;
  actorTextColor: string;
  actorLineColor: string;
  signalColor: string;
  signalTextColor: string;
  labelBoxBkgColor: string;
  labelBoxBorderColor: string;
  labelTextColor: string;
  loopTextColor: string;
  noteBkgColor: string;
  noteBorderColor: string;
  noteTextColor: string;
  activationBkgColor: string;
  activationBorderColor: string;
  sequenceNumberColor: string;
  secondaryColor?: string;
  secondaryTextColor?: string;
  secondaryBorderColor?: string;
  tertiaryColor?: string;
  tertiaryTextColor?: string;
  tertiaryBorderColor?: string;
};

export type MermaidPresetDefinition = {
  /** 设计稿预设名称，供后续配色切换面板展示 */
  label: string;
  themeVariables: MermaidPresetVariables;
};

const FONT_FAMILY = '"Inter", "Noto Sans SC", sans-serif';

/** 页面卡片外壳（背景/边框/文字）配色，取自 Stitch 深浅两稿的页面 token。 */
const MERMAID_CHROME: Record<
  MermaidTheme,
  {
    surface: string;
    headerBg: string;
    codeBg: string;
    border: string;
    borderSubtle: string;
    text: string;
    actorLine: string;
    loopLine: string;
  }
> = {
  dark: {
    surface: "#191C24",
    headerBg: "#1E222C",
    codeBg: "#151820",
    border: "#2C313D",
    borderSubtle: "#232732",
    text: "#E6E8EF",
    actorLine: "#2C313D",
    loopLine: "#383F52",
  },
  light: {
    // Crystal Light 图表卡片外壳（取自主题色板第 06 节）
    surface: "#FFFFFF",
    headerBg: "#F7F9FD",
    codeBg: "#F7F9FD",
    border: "#E3E8F0",
    borderSubtle: "#EDF0F5",
    text: "#293244",
    actorLine: "#9AA6BA",
    loopLine: "#9AA6BA",
  },
};

export const MERMAID_PRESETS: Record<MermaidTheme, Record<MermaidThemePreset, MermaidPresetDefinition>> = {
  dark: {
    pastel: {
      label: "马卡龙暗彩",
      themeVariables: {
        fontFamily: FONT_FAMILY,
        fontSize: "13px",
        background: "#191C24",
        mainBkg: "#1A2E4C",
        nodeBorder: "#2D4F82",
        primaryColor: "#252A54",
        primaryTextColor: "#C7D2FE",
        primaryBorderColor: "#454E96",
        secondaryColor: "#3B2A12",
        secondaryTextColor: "#FDE68A",
        secondaryBorderColor: "#6E4D1F",
        tertiaryColor: "#2F2052",
        tertiaryTextColor: "#DDD6FE",
        tertiaryBorderColor: "#583C96",
        lineColor: "#748099",
        textColor: "#E6E8EF",
        clusterBkg: "#151820",
        clusterBorder: "#2C313D",
        edgeLabelBackground: "#191C24",
        actorBkg: "#1A2E4C",
        actorBorder: "#2D4F82",
        actorTextColor: "#BFDBFE",
        actorLineColor: "#383F52",
        signalColor: "#94A3B8",
        signalTextColor: "#E6E8EF",
        labelBoxBkgColor: "#2F2052",
        labelBoxBorderColor: "#583C96",
        labelTextColor: "#DDD6FE",
        loopTextColor: "#94A3B8",
        noteBkgColor: "#3B2A12",
        noteBorderColor: "#6E4D1F",
        noteTextColor: "#FDE68A",
        activationBkgColor: "#252A54",
        activationBorderColor: "#6366F1",
        sequenceNumberColor: "#13151B",
      },
    },
    ocean: {
      label: "深海青蓝",
      themeVariables: {
        fontFamily: FONT_FAMILY,
        fontSize: "13px",
        background: "#191C24",
        mainBkg: "#1A2E4C",
        nodeBorder: "#2D4F82",
        primaryColor: "#132E38",
        primaryTextColor: "#99F6E4",
        primaryBorderColor: "#1F4E5E",
        lineColor: "#748099",
        textColor: "#E6E8EF",
        clusterBkg: "#151820",
        clusterBorder: "#23354A",
        edgeLabelBackground: "#191C24",
        actorBkg: "#1A2E4C",
        actorBorder: "#2D4F82",
        actorTextColor: "#BAE6FD",
        actorLineColor: "#383F52",
        signalColor: "#7DD3FC",
        signalTextColor: "#E6E8EF",
        labelBoxBkgColor: "#252A54",
        labelBoxBorderColor: "#454E96",
        labelTextColor: "#C7D2FE",
        loopTextColor: "#94A3B8",
        noteBkgColor: "#132E38",
        noteBorderColor: "#1F4E5E",
        noteTextColor: "#99F6E4",
        activationBkgColor: "#1A2E4C",
        activationBorderColor: "#38BDF8",
        sequenceNumberColor: "#13151B",
      },
    },
    warm: {
      label: "暖砂霓虹",
      themeVariables: {
        fontFamily: FONT_FAMILY,
        fontSize: "13px",
        background: "#191C24",
        mainBkg: "#3B2A12",
        nodeBorder: "#6E4D1F",
        primaryColor: "#3D1D2C",
        primaryTextColor: "#FECDD3",
        primaryBorderColor: "#6B314C",
        lineColor: "#8C827A",
        textColor: "#E6E8EF",
        clusterBkg: "#151820",
        clusterBorder: "#332C26",
        edgeLabelBackground: "#191C24",
        actorBkg: "#3B2A12",
        actorBorder: "#6E4D1F",
        actorTextColor: "#FDE68A",
        actorLineColor: "#443B34",
        signalColor: "#A8A29E",
        signalTextColor: "#E6E8EF",
        labelBoxBkgColor: "#3D1D2C",
        labelBoxBorderColor: "#6B314C",
        labelTextColor: "#FECDD3",
        loopTextColor: "#A8A29E",
        noteBkgColor: "#3D2415",
        noteBorderColor: "#6B3D22",
        noteTextColor: "#FED7AA",
        activationBkgColor: "#3B2A12",
        activationBorderColor: "#F59E0B",
        sequenceNumberColor: "#13151B",
      },
    },
  },
  light: {
    pastel: {
      label: "Crystal Light",
      themeVariables: {
        fontFamily: FONT_FAMILY,
        fontSize: "13px",
        background: "#FFFFFF",
        mainBkg: "#ECF0FF",
        nodeBorder: "#BFC9F7",
        primaryColor: "#F0F6FE",
        primaryTextColor: "#2B6CB8",
        primaryBorderColor: "#AECDF5",
        secondaryColor: "#EFFAF8",
        secondaryTextColor: "#0F7B72",
        secondaryBorderColor: "#9EDCD6",
        tertiaryColor: "#F5F2FD",
        tertiaryTextColor: "#6D4CC2",
        tertiaryBorderColor: "#C9B8F2",
        lineColor: "#9AA6BA",
        textColor: "#293244",
        clusterBkg: "#F7F9FC",
        clusterBorder: "#E3E8F0",
        edgeLabelBackground: "#FFFFFF",
        actorBkg: "#ECF0FF",
        actorBorder: "#BFC9F7",
        actorTextColor: "#3949B5",
        actorLineColor: "#9AA6BA",
        signalColor: "#7C889C",
        signalTextColor: "#465268",
        labelBoxBkgColor: "#F5F2FD",
        labelBoxBorderColor: "#C9B8F2",
        labelTextColor: "#6D4CC2",
        loopTextColor: "#465268",
        noteBkgColor: "#FDF7EE",
        noteBorderColor: "#EED0A0",
        noteTextColor: "#A6701B",
        activationBkgColor: "#ECF0FF",
        activationBorderColor: "#BFC9F7",
        sequenceNumberColor: "#FFFFFF",
      },
    },
    ocean: {
      label: "晴空青蓝",
      themeVariables: {
        fontFamily: FONT_FAMILY,
        fontSize: "13px",
        background: "#FFFFFF",
        mainBkg: "#E0F2FE",
        nodeBorder: "#BAE6FD",
        primaryColor: "#CFFAFE",
        primaryTextColor: "#155E75",
        primaryBorderColor: "#A5F3FC",
        lineColor: "#94A3B8",
        textColor: "#0F172A",
        clusterBkg: "#F8FAFC",
        clusterBorder: "#E2E8F0",
        edgeLabelBackground: "#FFFFFF",
        actorBkg: "#E0F2FE",
        actorBorder: "#BAE6FD",
        actorTextColor: "#0C4A6E",
        actorLineColor: "#CBD5E1",
        signalColor: "#64748B",
        signalTextColor: "#1E293B",
        labelBoxBkgColor: "#E0E7FF",
        labelBoxBorderColor: "#C7D2FE",
        labelTextColor: "#3730A3",
        loopTextColor: "#475569",
        noteBkgColor: "#CCFBF1",
        noteBorderColor: "#99F6E4",
        noteTextColor: "#115E59",
        activationBkgColor: "#E0F2FE",
        activationBorderColor: "#7DD3FC",
        sequenceNumberColor: "#FFFFFF",
      },
    },
    warm: {
      label: "晨曦暖粉",
      themeVariables: {
        fontFamily: FONT_FAMILY,
        fontSize: "13px",
        background: "#FFFFFF",
        mainBkg: "#FEF3C7",
        nodeBorder: "#FDE68A",
        primaryColor: "#FFE4E6",
        primaryTextColor: "#9F1239",
        primaryBorderColor: "#FECDD3",
        lineColor: "#A8A29E",
        textColor: "#1C1917",
        clusterBkg: "#FAFAF9",
        clusterBorder: "#E7E5E4",
        edgeLabelBackground: "#FFFFFF",
        actorBkg: "#FEF3C7",
        actorBorder: "#FDE68A",
        actorTextColor: "#78350F",
        actorLineColor: "#D6D3D1",
        signalColor: "#78716C",
        signalTextColor: "#292524",
        labelBoxBkgColor: "#FFE4E6",
        labelBoxBorderColor: "#FECDD3",
        labelTextColor: "#9F1239",
        loopTextColor: "#57534E",
        noteBkgColor: "#FFEDD5",
        noteBorderColor: "#FED7AA",
        noteTextColor: "#9A3412",
        activationBkgColor: "#FEF3C7",
        activationBorderColor: "#FCD34D",
        sequenceNumberColor: "#FFFFFF",
      },
    },
  },
};

/** 设计稿 classDef 中的 5 个语义色；用于给未显式指定 classDef 的默认节点轮换着色。 */
export const MERMAID_NODE_TONES = ["sky", "butter", "indigo", "lavender", "mint"] as const;
export type MermaidNodeTone = (typeof MERMAID_NODE_TONES)[number];
export type MermaidNodeColor = { fill: string; stroke: string; text: string };

export const MERMAID_NODE_PALETTES: Record<
  MermaidTheme,
  Record<MermaidThemePreset, Record<MermaidNodeTone, MermaidNodeColor>>
> = {
  dark: {
    pastel: {
      sky: { fill: "#1A2E4C", stroke: "#2D4F82", text: "#BAE6FD" },
      butter: { fill: "#3B2A12", stroke: "#6E4D1F", text: "#FDE68A" },
      indigo: { fill: "#252A54", stroke: "#454E96", text: "#C7D2FE" },
      lavender: { fill: "#2F2052", stroke: "#583C96", text: "#DDD6FE" },
      mint: { fill: "#11362B", stroke: "#21634F", text: "#6EE7B7" },
    },
    ocean: {
      sky: { fill: "#1A2E4C", stroke: "#2D4F82", text: "#BAE6FD" },
      butter: { fill: "#132E38", stroke: "#1F4E5E", text: "#99F6E4" },
      indigo: { fill: "#252A54", stroke: "#454E96", text: "#C7D2FE" },
      lavender: { fill: "#2F2052", stroke: "#583C96", text: "#E9D5FF" },
      mint: { fill: "#11362B", stroke: "#21634F", text: "#6EE7B7" },
    },
    warm: {
      sky: { fill: "#3D2415", stroke: "#6B3D22", text: "#FED7AA" },
      butter: { fill: "#3B2A12", stroke: "#6E4D1F", text: "#FDE68A" },
      indigo: { fill: "#3D1D2C", stroke: "#6B314C", text: "#FECDD3" },
      lavender: { fill: "#2F2052", stroke: "#583C96", text: "#E9D5FF" },
      mint: { fill: "#11362B", stroke: "#21634F", text: "#6EE7B7" },
    },
  },
  light: {
    pastel: {
      // Crystal Light 架构图节点色：蓝 / 琥珀 / 靛蓝 / 紫 / 青绿
      sky: { fill: "#F0F6FE", stroke: "#AECDF5", text: "#2B6CB8" },
      butter: { fill: "#FDF7EE", stroke: "#EED0A0", text: "#A6701B" },
      indigo: { fill: "#ECF0FF", stroke: "#BFC9F7", text: "#3949B5" },
      lavender: { fill: "#F5F2FD", stroke: "#C9B8F2", text: "#6D4CC2" },
      mint: { fill: "#EFFAF8", stroke: "#9EDCD6", text: "#0F7B72" },
    },
    ocean: {
      sky: { fill: "#E0F2FE", stroke: "#BAE6FD", text: "#075985" },
      butter: { fill: "#CCFBF1", stroke: "#99F6E4", text: "#115E59" },
      indigo: { fill: "#E0E7FF", stroke: "#C7D2FE", text: "#3730A3" },
      lavender: { fill: "#F3E8FF", stroke: "#E9D5FF", text: "#6B21A8" },
      mint: { fill: "#DCFCE7", stroke: "#BBF7D0", text: "#166534" },
    },
    warm: {
      sky: { fill: "#FFEDD5", stroke: "#FED7AA", text: "#9A3412" },
      butter: { fill: "#FEF3C7", stroke: "#FDE68A", text: "#78350F" },
      indigo: { fill: "#FFE4E6", stroke: "#FECDD3", text: "#9F1239" },
      lavender: { fill: "#F3E8FF", stroke: "#E9D5FF", text: "#6B21A8" },
      mint: { fill: "#DCFCE7", stroke: "#BBF7D0", text: "#166534" },
    },
  },
};

/** 生成 Mermaid 初始化配置：深浅主题都使用 base 主题 + 明确色板，避免跟随 Mermaid 默认主题漂移。 */
export function buildMermaidConfig(
  theme: MermaidTheme,
  preset: MermaidThemePreset = DEFAULT_MERMAID_PRESET,
): MermaidConfig {
  const { themeVariables } = MERMAID_PRESETS[theme][preset];
  return {
    theme: "base",
    fontFamily: themeVariables.fontFamily,
    flowchart: {
      curve: "basis",
      padding: 14,
      nodeSpacing: 36,
      rankSpacing: 44,
      useMaxWidth: true,
    },
    sequence: {
      actorMargin: 60,
      boxMargin: 12,
      messageMargin: 38,
      mirrorActors: false,
      useMaxWidth: true,
      rightAngles: false,
    },
    themeVariables: { ...themeVariables },
  };
}

/**
 * 生成图表卡片使用的 CSS 变量。
 * 后续切换深/浅主题或配色预设时，只需重算这组变量并让图表重新渲染。
 */
export function mermaidThemeVars(
  theme: MermaidTheme,
  preset: MermaidThemePreset = DEFAULT_MERMAID_PRESET,
): CSSProperties {
  const palette = MERMAID_PRESETS[theme][preset].themeVariables;
  const nodePalette = MERMAID_NODE_PALETTES[theme][preset];
  const chrome = MERMAID_CHROME[theme];
  const toneVars: Record<string, string> = {};
  for (const tone of MERMAID_NODE_TONES) {
    toneVars[`--mermaid-tone-${tone}-fill`] = nodePalette[tone].fill;
    toneVars[`--mermaid-tone-${tone}-stroke`] = nodePalette[tone].stroke;
    toneVars[`--mermaid-tone-${tone}-text`] = nodePalette[tone].text;
  }
  return {
    "--mermaid-surface": chrome.surface,
    "--mermaid-header-bg": chrome.headerBg,
    "--mermaid-code-bg": chrome.codeBg,
    "--mermaid-border": chrome.border,
    "--mermaid-border-subtle": chrome.borderSubtle,
    "--mermaid-text": chrome.text,
    "--mermaid-actor-line": chrome.actorLine,
    "--mermaid-loop-line": chrome.loopLine,
    "--mermaid-activation-bg": palette.activationBkgColor,
    "--mermaid-activation-border": palette.activationBorderColor,
    "--mermaid-main-bkg": palette.mainBkg,
    "--mermaid-main-text": palette.textColor,
    "--mermaid-node-border": palette.nodeBorder,
    ...toneVars,
  } as CSSProperties;
}
