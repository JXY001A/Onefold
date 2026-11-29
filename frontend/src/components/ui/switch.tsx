import * as SwitchPrimitive from "@radix-ui/react-switch";
import clsx from "clsx";

type Props = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** 无障碍标签 */
  label: string;
  disabled?: boolean;
  /** 开启态配色：success（默认，翡翠绿）或 primary（主题主色，如 Skill 页） */
  tone?: "success" | "primary";
  className?: string;
};

/** 全站唯一开关出口（Radix Switch）：键盘/aria 由无头层保证，样式统一。 */
export default function Switch({ checked, onCheckedChange, label, disabled, tone = "success", className }: Props) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={label}
      className={clsx(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:outline-dark-primary",
        checked
          ? tone === "primary"
            ? "bg-light-primary dark:bg-dark-primary"
            : "bg-light-success dark:bg-dark-success"
          : "bg-light-surface-container-highest dark:bg-dark-surface-container-highest",
        className,
      )}
    >
      <SwitchPrimitive.Thumb
        className={clsx(
          "pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform duration-state-change",
          checked
            ? tone === "primary"
              ? "translate-x-[18px] bg-light-on-primary dark:bg-dark-on-primary"
              : "translate-x-[18px] bg-light-on-success dark:bg-dark-on-success"
            : "translate-x-[3px] bg-light-on-surface-variant dark:bg-dark-on-surface-variant",
        )}
      />
    </SwitchPrimitive.Root>
  );
}
