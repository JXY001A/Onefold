import clsx from "clsx";

type Props = {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
  /** 「更多/收起」类切换按钮可传，供给 aria-expanded */
  ariaExpanded?: boolean;
};

/** 可切换筛选胶囊（分类 pills / 更多按钮）：全站唯一 chip 出口。 */
export default function Chip({ active, onClick, children, className, ariaExpanded }: Props) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-expanded={ariaExpanded}
      onClick={onClick}
      className={clsx(
        "rounded-sm px-2.5 py-1 font-label text-label-sm transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary",
        active
          ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
          : "bg-light-surface text-light-on-surface-variant hover:bg-light-surface-container dark:bg-dark-surface dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container",
        className,
      )}
    >
      {children}
    </button>
  );
}
