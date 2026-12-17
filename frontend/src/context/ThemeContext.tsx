import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

type Theme = "dark" | "light";
/** 主题偏好：跟随系统 / 固定亮色 / 固定暗色；默认跟随系统。 */
export type ThemeMode = "system" | "light" | "dark";
type ThemeState = {
  /** 当前实际生效的主题（system 模式下由系统偏好解析） */
  theme: Theme;
  /** 当前用户选择的主题偏好 */
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  toggle: () => void;
};

const Ctx = createContext<ThemeState | null>(null);
// 独立 key：忽略旧版本自动写入的 onefold-theme，保证新默认始终是跟随系统
const KEY = "onefold-theme-mode";

/** 读取持久化偏好：显式选择 light/dark 才固定，缺省或 system 均按跟随系统处理。 */
function readStoredMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    /* 隐私模式下读失败时回落到跟随系统 */
  }
  return "system";
}

/** 读取系统暗色偏好；不支持 matchMedia 时按亮色处理。 */
function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}

/** 双主题：默认跟随系统，可手动切到亮/暗并持久化，同步 <html> 的 .dark 类与主题色。 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readStoredMode);
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);

  // 系统配色变化时实时刷新（是否真正生效取决于当前是否处于 system 模式）
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  const theme: Theme = mode === "system" ? (systemDark ? "dark" : "light") : mode;

  // 将实际主题写入根节点与浏览器顶栏颜色，供 Tailwind dark: 变体和原生控件使用
  useEffect(() => {
    const dark = theme === "dark";
    document.documentElement.classList.toggle("dark", dark);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#070B16" : "#F7F9FC");
  }, [theme]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      if (next === "system") localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch {
      /* 隐私模式下忽略持久化失败 */
    }
  }, []);

  const toggle = useCallback(() => {
    setMode(theme === "dark" ? "light" : "dark");
  }, [setMode, theme]);

  const value = useMemo(() => ({ theme, mode, setMode, toggle }), [theme, mode, setMode, toggle]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTheme 必须在 ThemeProvider 内使用");
  return ctx;
}
