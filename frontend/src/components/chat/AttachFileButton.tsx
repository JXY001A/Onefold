import { useRef } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ATTACHMENT_MAX_COUNT,
  ATTACHMENT_MAX_MB,
  DOCUMENT_ACCEPT,
  IMAGE_ACCEPT,
} from "../../lib/attachments";
import { COMPOSER_TOOL_TONE } from "../../lib/composerStyles";
import Button from "../ui/button";
import { FilePickerInput } from "../ui/file-drop";
import Icon from "../ui/Icon";

type Props = {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  /** 游客不允许上传，入口禁用并提示登录 */
  canAttach?: boolean;
};

const ITEM =
  "flex cursor-pointer select-none items-start gap-gutter-sm rounded-sm px-2 py-2 outline-none data-[highlighted]:bg-light-composer-hover dark:data-[highlighted]:bg-dark-composer-hover";

/** 添加内容按钮：图标态 32px，菜单内可选图片或文档，并提示拖拽、粘贴与数量/大小限制。 */
export default function AttachFileButton({ onFiles, disabled = false, canAttach = true }: Props) {
  const imageRef = useRef<HTMLInputElement>(null);
  const docRef = useRef<HTMLInputElement>(null);
  const blocked = disabled || !canAttach;

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button
            variant="ghost"
            size="icon"
            disabled={blocked}
            aria-label="添加附件"
            title={canAttach ? "添加附件（图片或文档）" : "登录后可上传图片与文档"}
            className={`shrink-0 !h-8 !w-8 !rounded-tool !p-0 ${COMPOSER_TOOL_TONE}`}
          >
            <Icon name="attach_file" size={18} />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            side="top"
            sideOffset={8}
            className="z-50 w-72 rounded-md border border-light-composer-border bg-light-surface p-1 shadow-mention data-[state=open]:animate-menu-in dark:border-dark-composer-border dark:bg-dark-surface-container dark:shadow-mention-dark"
          >
            <DropdownMenu.Label className="px-2 py-1 font-label text-label-sm text-light-composer-placeholder dark:text-dark-composer-placeholder">
              添加附件
            </DropdownMenu.Label>
            <DropdownMenu.Item className={ITEM} onSelect={() => imageRef.current?.click()}>
              <Icon name="image" size={16} className="mt-0.5 shrink-0 text-light-primary dark:text-dark-primary" />
              <span className="flex min-w-0 flex-col">
                <span className="font-label text-label-md text-light-composer-text dark:text-dark-composer-text">图片</span>
                <span className="font-label text-label-sm text-light-composer-placeholder dark:text-dark-composer-placeholder">
                  PNG · JPG · WebP · GIF · BMP
                </span>
              </span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={ITEM} onSelect={() => docRef.current?.click()}>
              <Icon name="description" size={16} className="mt-0.5 shrink-0 text-light-primary dark:text-dark-primary" />
              <span className="flex min-w-0 flex-col">
                <span className="font-label text-label-md text-light-composer-text dark:text-dark-composer-text">文档与文件</span>
                <span className="font-label text-label-sm text-light-composer-placeholder dark:text-dark-composer-placeholder">
                  PDF · Word · 文本 · Markdown · 代码
                </span>
              </span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-light-composer-separator dark:bg-dark-composer-separator" />
            <p className="px-2 py-1 font-label text-label-sm text-light-composer-placeholder dark:text-dark-composer-placeholder">
              也可直接拖拽或粘贴文件；最多 {ATTACHMENT_MAX_COUNT} 个，单文件 ≤ {ATTACHMENT_MAX_MB}MB
            </p>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <FilePickerInput
        inputRef={imageRef}
        onFiles={onFiles}
        accept={IMAGE_ACCEPT}
        disabled={blocked}
      />
      <FilePickerInput
        inputRef={docRef}
        onFiles={onFiles}
        accept={DOCUMENT_ACCEPT}
        disabled={blocked}
      />
    </>
  );
}
