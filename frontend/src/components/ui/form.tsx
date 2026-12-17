import clsx from "clsx";
import type { InputHTMLAttributes, ReactNode, Ref, TextareaHTMLAttributes } from "react";

/** 表单输入统一样式：40px 高、聚焦主色描边，暗亮通用。 */
export const fieldClass =
  "h-10 w-full rounded border border-light-outline-variant bg-light-surface px-gutter-md py-2 font-body text-body-sm text-light-on-surface outline-none transition-colors duration-state-change placeholder:text-light-placeholder focus:border-light-primary disabled:opacity-60 dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface dark:placeholder:text-dark-outline dark:focus:border-dark-primary";

/** 多行输入统一样式：与 TextInput 同一套描边/聚焦规则，固定最小高度。 */
export const textareaClass = clsx(
  fieldClass.replace("h-10", "min-h-[96px]"),
  "resize-y",
);

/** 带可见 label 的字段容器（2.0 表单规范）。 */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={clsx(fieldClass, className)} />;
}

export function Textarea({
  className,
  variant = "default",
  ref,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { variant?: "default" | "bare"; ref?: Ref<HTMLTextAreaElement> }) {
  if (variant === "bare") {
    // 裸输入：无边框/底/内边距，聚焦态由输入底座（focus-within）表达
    return (
      <textarea
        ref={ref}
        {...rest}
        className={clsx(
          "w-full resize-none border-0 bg-transparent p-0 text-light-composer-text outline-none placeholder:text-light-composer-placeholder focus:outline-none focus:ring-0 focus-visible:outline-none disabled:opacity-60 dark:text-dark-composer-text dark:placeholder:text-dark-composer-placeholder",
          className,
        )}
      />
    );
  }
  return <textarea ref={ref} {...rest} className={clsx(textareaClass, className)} />;
}
