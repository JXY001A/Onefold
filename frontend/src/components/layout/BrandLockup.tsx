import clsx from "clsx";
import BrandMark from "./BrandMark";

type Props = {
  className?: string;
  /** 紧凑组合：仅缩小尺寸，主标识仍使用完整 Neural Unity 版 */
  compact?: boolean;
  /** 是否展示中文「归一」 */
  showChinese?: boolean;
  markClassName?: string;
  wordmarkClassName?: string;
  /** 固定深色品牌页使用 cosmic 配色，避免亮色主题下文字/标识看不清 */
  tone?: "theme" | "cosmic";
};

/** 水平品牌组合：Neural Unity 标识 + Onefold 字标（+ 中文归一）。 */
export default function BrandLockup({
  className,
  compact = false,
  showChinese = true,
  markClassName,
  wordmarkClassName,
  tone = "theme",
}: Props) {
  return (
    <span className={clsx("inline-flex items-center gap-gutter-sm", className)}>
      <BrandMark
        className={markClassName ?? (compact ? "h-6 w-6" : "h-9 w-9")}
        tone={tone}
      />
      <span className="inline-flex items-baseline gap-gutter-sm">
        <span
          className={clsx(
            "wordmark-onefold",
            tone === "cosmic"
              ? "text-cosmic-text"
              : "text-light-on-surface dark:text-dark-on-surface",
            wordmarkClassName ?? (compact ? "text-title-md" : "text-headline-lg"),
          )}
        >
          Onefold
        </span>
        {showChinese && (
          <>
            <span
              className={clsx(
                "w-px self-center",
                tone === "cosmic"
                  ? "bg-cosmic-secondary/30"
                  : "bg-light-outline-variant dark:bg-dark-outline-variant",
                compact ? "h-3" : "h-3.5",
              )}
            />
            <span
              className={clsx(
                "font-body tracking-widest",
                tone === "cosmic"
                  ? "text-cosmic-secondary"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant",
                compact ? "text-label-sm" : "text-body-sm",
              )}
            >
              归一
            </span>
          </>
        )}
      </span>
    </span>
  );
}
