/** 未读数角标：0 隐藏，>99 显示 99+。 */
export default function UnreadBadge({ count, className = "" }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      aria-label={`${count} 条未读消息`}
      className={`inline-flex min-w-[18px] items-center justify-center rounded-full bg-light-error-strong px-1 font-mono text-[10px] leading-[16px] text-light-on-error dark:bg-dark-error dark:text-dark-on-error ${className}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
