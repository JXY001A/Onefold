import { createContext, useCallback, useContext, useEffect } from "react";
import type { ReactNode } from "react";

type Theme = "dark" | "light";
type ThemeState = { theme: Theme; toggle: () => void };

const Ctx = createContext<ThemeState | null>(null);

/** 亮色主题暂时停用，当前固定暗色；保留上下文接口供后续恢复。 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.classList.add("dark");
  }, []);

  // 亮色主题功能暂未开放，恢复时在这里接回 localStorage 与主题切换
  const toggle = useCallback(() => {}, []);

  return <Ctx.Provider value={{ theme: "dark", toggle }}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTheme 必须在 ThemeProvider 内使用");
  return ctx;
}
