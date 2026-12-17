import clsx from "clsx";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

/**
 * 全站唯一按钮出口：统一 hover/按压/focus-visible/disabled 状态与圆角。
 * 视觉通过 variant/size/className 组合，禁止页面再散写原生 <button> 样式。
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "text";
export type ButtonSize = "md" | "sm" | "xs" | "icon";

const VARIANTS: Record<ButtonVariant, string> = {
  // 主操作：主色实心，悬停/按压使用 Crystal Light 指定色阶
  primary:
    "bg-light-primary text-light-on-primary hover:bg-light-primary-hover active:bg-light-primary-active dark:bg-dark-primary dark:text-dark-on-primary dark:hover:bg-dark-primary dark:hover:opacity-90 dark:active:bg-dark-primary dark:active:opacity-90",
  // 次级操作：描边表面
  secondary:
    "border border-light-outline-variant bg-light-surface text-light-on-surface hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high",
  // 幽灵：无底无描边，悬停出底色
  ghost:
    "text-light-on-surface-variant hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface",
  // 危险实心（确认删除等）：亮色取加深红保证白字对比度
  danger: "bg-light-error-strong text-light-on-error hover:opacity-90 dark:bg-dark-error dark:text-dark-on-error",
  // 纯文字操作（颜色由调用方 className 指定，如下划线链接、编辑/删除文字）
  text: "bg-transparent hover:underline underline-offset-2",
};

const SIZES: Record<ButtonSize, string> = {
  // 尺寸统一固定高度：md 40px 表单主按钮 / sm 32px 确认与操作按钮 / xs 28px 紧凑操作 / icon 28px 图标按钮
  md: "h-10 rounded-sm px-gutter-md font-label text-label-md",
  sm: "h-8 rounded-sm px-3 font-label text-label-md",
  xs: "h-7 rounded-sm px-2.5 font-label text-label-sm",
  icon: "h-7 w-7 rounded-sm p-0 font-label text-label-sm",
};

type Props = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>;

export default function Button({ variant = "primary", size = "md", className, children, type = "button", ...rest }: Props) {
  return (
    <button
      {...rest}
      type={type}
      className={clsx(
        "inline-flex items-center justify-center gap-gutter-xs transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:outline-dark-primary",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {children}
    </button>
  );
}
