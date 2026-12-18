import { useEffect, useState } from "react";
import Button from "./button";
import Icon from "./Icon";

/** 统一面板全屏状态：支持 Esc 退出并锁定背景滚动，供右侧面板复用。 */
export function usePanelFullscreen() {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFullscreen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [fullscreen]);

  return {
    fullscreen,
    enter: () => setFullscreen(true),
    exit: () => setFullscreen(false),
    toggle: () => setFullscreen((value) => !value),
  };
}

/** 标准全屏覆盖层样式：fixed 铺满视口，覆盖右侧检查器与导航。 */
export function fullscreenPanelClass(fullscreen: boolean, base: string): string {
  return fullscreen
    ? `fixed inset-0 z-[60] h-screen w-screen bg-light-background dark:bg-dark-background ${base}`
    : base;
}

/** 标准全屏入口按钮：所有右侧面板统一使用「窗口全屏 / 退出全屏」交互。 */
export function FullscreenButton({
  fullscreen,
  onToggle,
  className,
}: {
  fullscreen: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={onToggle}
      aria-label={fullscreen ? "退出全屏" : "窗口全屏"}
      title={fullscreen ? "退出全屏（Esc）" : "窗口全屏（Esc 退出）"}
      className={`!h-7 shrink-0 !rounded-sm !px-2 !py-0 !text-label-sm text-light-outline dark:text-dark-outline ${className ?? ""}`}
    >
      <span className="flex items-center gap-1">
        <Icon name={fullscreen ? "fullscreen_exit" : "fullscreen"} size={15} />
        {fullscreen ? "退出全屏" : "窗口全屏"}
      </span>
    </Button>
  );
}

/** 标准全屏退出按钮：所有面板统一固定在右上角，Esc 同样退出。 */
export function FullscreenExitButton({ onExit }: { onExit: () => void }) {
  return (
    <div className="fixed right-3 top-3 z-30">
      <Button
        variant="secondary"
        size="icon"
        onClick={onExit}
        aria-label="退出全屏"
        title="退出全屏（Esc）"
        className="!h-8 !w-8 rounded-full border bg-light-surface/85 shadow-sm backdrop-blur dark:bg-dark-surface/85"
      >
        <Icon name="fullscreen_exit" size={16} />
      </Button>
    </div>
  );
}
