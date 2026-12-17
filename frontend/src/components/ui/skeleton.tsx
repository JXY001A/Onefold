import clsx from "clsx";
import type { CSSProperties } from "react";

/** 统一骨架块：复用全局 .of-skeleton 扫光；颜色/明暗主题由 CSS 变量控制。 */
export default function Skeleton({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  return <span aria-hidden="true" className={clsx("of-skeleton block rounded-sm", className)} style={style} />;
}
