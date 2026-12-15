import clsx from "clsx";
import type { KeyboardEvent, ReactNode } from "react";

type Props = {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
  /** 禁用时不响应点击/键盘（用于运行中会话等场景） */
  disabled?: boolean;
  /** 原生 title 提示（会话标题等） */
  title?: string;
  /** 无可见文字的可选行需要显式无障碍名称 */
  ariaLabel?: string;
  className?: string;
};

/** 可选择列表行（文档 / Skill 等）：统一 role=button、aria-pressed、Enter/Space 与焦点环；
 * 行样式由调用方 className 决定，本组件只负责行为与语义。 */
export default function SelectableRow({ selected, onSelect, children, disabled = false, title, ariaLabel, className }: Props) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-pressed={selected}
      aria-disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      onClick={() => {
        if (!disabled) onSelect();
      }}
      onKeyDown={onKeyDown}
      className={clsx(
        "outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        className,
      )}
    >
      {children}
    </div>
  );
}
