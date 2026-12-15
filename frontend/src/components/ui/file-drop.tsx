import clsx from "clsx";
import { useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import Button, { type ButtonVariant } from "./button";

type BaseProps = {
  onFile: (file: File) => void;
  disabled?: boolean;
  /** 逗号分隔的 accept 列表；默认不限 */
  accept?: string;
};

function HiddenFileInput({
  inputRef,
  onFile,
  disabled,
  accept,
}: BaseProps & { inputRef: React.RefObject<HTMLInputElement | null> }) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFile(file);
    e.target.value = "";
  };
  return (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      className="hidden"
      disabled={disabled}
      onChange={pick}
      data-ui-file-input
    />
  );
}

/** 暴露 ref 的隐藏文件选择 input，供菜单等外部触发器调用（仍是 ui/ 内唯一原生 input 出口）。 */
export function FilePickerInput({
  inputRef,
  onFiles,
  accept,
  disabled = false,
  multiple = true,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onFiles: (files: File[]) => void;
  accept?: string;
  disabled?: boolean;
  multiple?: boolean;
}) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) onFiles(files);
  };
  return (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      multiple={multiple}
      className="hidden"
      disabled={disabled}
      onChange={pick}
      data-ui-file-input
    />
  );
}

/** 按钮式文件选择：外观走 ui/Button，内部不可见原生 input（FileDrop 家族成员）。 */
export function FilePickerButton({
  onFile,
  disabled = false,
  accept,
  variant = "secondary",
  className,
  children,
}: BaseProps & { variant?: ButtonVariant; className?: string; children: ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant={variant} onClick={() => inputRef.current?.click()} disabled={disabled} className={className}>
        {children}
      </Button>
      <HiddenFileInput inputRef={inputRef} onFile={onFile} disabled={disabled} accept={accept} />
    </>
  );
}

/** 拖拽 + 键盘可操作的投放区：整块区域可点击/Enter/Space 打开文件选择，支持拖放。
 * 拖拽态通过 data-dragging 暴露给调用方 className 定制。 */
export function FileDrop({
  onFile,
  disabled = false,
  accept,
  className,
  children,
}: BaseProps & { className?: string; children: ReactNode }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const open = () => {
    if (!disabled) inputRef.current?.click();
  };

  const drop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFile(file);
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      data-dragging={dragging}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
      className={clsx(
        "cursor-pointer outline-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary",
        className,
      )}
    >
      <HiddenFileInput inputRef={inputRef} onFile={onFile} disabled={disabled} accept={accept} />
      {children}
    </div>
  );
}
