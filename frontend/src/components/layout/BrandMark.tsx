import { useId } from "react";
import clsx from "clsx";

type Props = {
  className?: string;
  /** 小尺寸简化版：去掉外弧与中心镂空，保证 24px 以下清晰 */
  sm?: boolean;
  compact?: boolean;
  title?: string;
  /** 固定深色品牌页（欢迎页）使用，避免跟随应用明暗主题导致对比度不足 */
  tone?: "theme" | "cosmic";
};

const THEME_ARC = "stroke-light-brand-purple dark:stroke-dark-secondary";
const THEME_BRIDGE = "stroke-light-brand-blue dark:stroke-dark-primary";
const THEME_NODE = "fill-light-brand-ink dark:fill-dark-on-surface";
const THEME_CORE = "fill-light-brand-blue dark:fill-dark-primary";
const COSMIC_ARC = "stroke-cosmic-purple";
const COSMIC_BRIDGE = "stroke-cosmic-primary";
const COSMIC_NODE = "fill-cosmic-text";
const COSMIC_CORE = "fill-cosmic-primary";

/** Onefold Neural Unity 品牌标识：默认完整 64u 主标识，sm/compact 用简化版。 */
export default function BrandMark({
  className,
  sm = false,
  compact = false,
  title = "Onefold",
  tone = "theme",
}: Props) {
  const arc = tone === "cosmic" ? COSMIC_ARC : THEME_ARC;
  const bridge = tone === "cosmic" ? COSMIC_BRIDGE : THEME_BRIDGE;
  const node = tone === "cosmic" ? COSMIC_NODE : THEME_NODE;
  const core = tone === "cosmic" ? COSMIC_CORE : THEME_CORE;
  const rawId = useId();
  const maskId = `onefold-aperture-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const sizing = className ?? (sm ? "h-6 w-6" : "h-8 w-8");

  if (sm || compact) {
    return (
      <svg viewBox="0 0 64 64" fill="none" className={clsx("shrink-0", sizing)} role="img" aria-label={title}>
        <path d="M32 16.5V24.2M45.4 39.8L38.7 35.9M18.6 39.8L25.3 35.9" className={bridge} strokeWidth="5.5" strokeLinecap="butt" />
        <circle cx="32" cy="11" r="5.2" className={node} />
        <circle cx="50.2" cy="42.5" r="5.2" className={node} />
        <circle cx="13.8" cy="42.5" r="5.2" className={node} />
        <circle cx="32" cy="32" r="8.2" className={core} />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 64 64" fill="none" className={clsx("shrink-0", sizing)} role="img" aria-label={title}>
      <defs>
        <mask id={maskId}>
          <rect width="64" height="64" fill="white" />
          <circle cx="32" cy="32" r="3.2" fill="black" />
        </mask>
      </defs>
      <path d="M18.6 15.8C13.6 20.1 10.6 26.5 11.1 33.4" className={arc} strokeWidth="4.5" strokeLinecap="butt" />
      <path d="M45.4 15.8C50.4 20.1 53.4 26.5 52.9 33.4" className={arc} strokeWidth="4.5" strokeLinecap="butt" />
      <path d="M22.8 50.9C28.7 53.7 35.3 53.7 41.2 50.9" className={arc} strokeWidth="4.5" strokeLinecap="butt" />
      <path d="M32 16.5V24.2M45.4 39.8L38.7 35.9M18.6 39.8L25.3 35.9" className={bridge} strokeWidth="5" strokeLinecap="butt" />
      <circle cx="32" cy="11" r="5.2" className={node} />
      <circle cx="50.2" cy="42.5" r="5.2" className={node} />
      <circle cx="13.8" cy="42.5" r="5.2" className={node} />
      <circle cx="32" cy="32" r="8.2" className={core} mask={`url(#${maskId})`} />
    </svg>
  );
}
