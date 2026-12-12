import * as TabsPrimitive from "@radix-ui/react-tabs";
import clsx from "clsx";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** 表面卡片：统一圆角与边框，暗亮通用。 */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx("rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface", className)}>
      {children}
    </div>
  );
}

/** 页头：标题 + 描述 + 右侧操作区。 */
export function PageHeader({ title, desc, actions }: { title: string; desc?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
      <div className="min-w-0 flex-1">
        <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">{title}</h2>
        {desc && <p className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{desc}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-gutter-sm">{actions}</div>}
    </div>
  );
}

type Tab = { key: string; label: string };

/** 胶囊标签页：选中态用主色容器，用于知识库 / 后台 / 账号。 */
export function PillTabs({ tabs, active, onChange }: { tabs: Tab[]; active: string; onChange: (key: string) => void }) {
  return (
    <div className="flex flex-wrap gap-gutter-sm">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={clsx(
            "rounded-sm px-gutter-md py-1.5 font-label text-label-md transition-colors duration-state-change",
            active === t.key
              ? "bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary"
              : "border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** 小徽章：分类 / 状态标记。 */
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "primary" | "warning" }) {
  const tones = {
    neutral: "bg-light-surface-container-high text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant",
    primary: "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container",
    warning: "bg-light-warning-container text-light-on-warning-container dark:bg-dark-warning-container dark:text-dark-on-warning-container",
  };
  return <span className={clsx("whitespace-nowrap rounded-sm px-2 py-0.5 font-label text-label-sm", tones[tone])}>{children}</span>;
}

/** 空态 / 次要说明文字。 */
export function EmptyText({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={clsx("font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant", className)}>{children}</p>;
}

type TabItem = { key: string; label: string };

const INDICATOR_TRANSITION = "left 180ms ease-out, width 180ms ease-out, opacity 120ms ease-out";

/**
 * 页签：下划线（后台/知识库）与分段胶囊（登录）。
 * Radix Tabs 提供键盘/aria；滑动指示器由真实布局测量驱动（180ms 过渡）。
 */
export function Tabs({
  tabs,
  active,
  onChange,
  variant = "underline",
  borderless = false,
  className,
}: {
  tabs: TabItem[];
  active: string;
  onChange: (key: string) => void;
  variant?: "underline" | "segmented" | "grid";
  /** 外层已有分隔线时关闭自身 border（检查器等嵌入场景） */
  borderless?: boolean;
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0, ready: false });

  // 测量当前激活项位置驱动滑动指示器；容器/标签尺寸变化（窗口缩放、文案变化）时同步
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const el = list.querySelector<HTMLElement>('[data-state="active"]');
    if (!el) return;
    const update = () => setIndicator({ left: el.offsetLeft, width: el.offsetWidth, ready: true });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(list);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, tabs.length, variant]);

  const segmented = variant === "segmented";
  const grid = variant === "grid";

  return (
    <TabsPrimitive.Root value={active} onValueChange={onChange}>
      <TabsPrimitive.List
        ref={listRef}
        style={grid ? { gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` } : undefined}
        className={clsx(
          "relative",
          segmented
            ? "inline-flex items-center gap-1 rounded-full bg-light-surface-container-low p-1 dark:bg-dark-surface-container-low"
            : grid
              ? `grid ${borderless ? "" : "border-b border-light-outline-variant dark:border-dark-outline-variant"}`
              : `flex flex-wrap items-center gap-gutter-lg ${borderless ? "" : "border-b border-light-outline-variant dark:border-dark-outline-variant"}`,
          className,
        )}
      >
        <span
          aria-hidden="true"
          className={clsx(
            "absolute transition-[left,width,opacity] duration-200 ease-out",
            segmented
              ? "inset-y-1 rounded-full bg-light-primary dark:bg-dark-primary"
              : "bottom-0 h-0.5 bg-light-primary dark:bg-dark-primary",
          )}
          style={{
            left: indicator.left,
            width: indicator.width,
            opacity: indicator.ready ? 1 : 0,
            transition: INDICATOR_TRANSITION,
          }}
        />
        {tabs.map((t) => (
          <TabsPrimitive.Trigger
            key={t.key}
            value={t.key}
            className={clsx(
              "relative z-10 outline-none transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary",
              segmented
                ? "rounded-full px-gutter-md py-1 font-label text-label-sm"
                : grid
                  ? "px-1 py-3 text-center font-label text-label-md"
                  : "-mb-px border-b-2 border-transparent pb-2 font-label text-label-md",
              active === t.key
                ? segmented
                  ? "text-light-on-primary dark:text-dark-on-primary"
                  : "text-light-on-surface dark:text-dark-on-surface"
                : segmented
                  ? "text-light-on-surface-variant hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:text-dark-on-surface"
                  : "text-light-on-surface-variant hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:text-dark-on-surface",
            )}
          >
            {t.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}
