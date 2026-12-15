import { useRef } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ATTACHMENT_MAX_COUNT,
  ATTACHMENT_MAX_MB,
  DOCUMENT_ACCEPT,
  IMAGE_ACCEPT,
} from "../../lib/attachments";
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
  "flex cursor-pointer select-none items-start gap-gutter-sm rounded-sm px-2 py-2 outline-none data-[highlighted]:bg-light-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high";

/** 添加内容菜单：分别选择图片或文档，同时提示拖拽、粘贴与数量/大小限制。 */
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
            size="sm"
            disabled={blocked}
            aria-label="添加图片或文档"
            title={canAttach ? "添加图片或文档" : "登录后可上传图片与文档"}
            className="shrink-0 gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant"
          >
            <Icon name="add" size={16} />
            {canAttach ? "添加" : "登录后上传"}
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            side="top"
            sideOffset={8}
            className="z-50 w-72 rounded-md border border-light-outline-variant bg-light-surface p-1 shadow-lg data-[state=open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container"
          >
            <DropdownMenu.Label className="px-2 py-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
              添加内容
            </DropdownMenu.Label>
            <DropdownMenu.Item className={ITEM} onSelect={() => imageRef.current?.click()}>
              <Icon name="image" size={16} className="mt-0.5 shrink-0 text-light-primary dark:text-dark-primary" />
              <span className="flex min-w-0 flex-col">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">图片</span>
                <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                  PNG · JPG · WebP · GIF · BMP
                </span>
              </span>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={ITEM} onSelect={() => docRef.current?.click()}>
              <Icon name="description" size={16} className="mt-0.5 shrink-0 text-light-primary dark:text-dark-primary" />
              <span className="flex min-w-0 flex-col">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">文档与文件</span>
                <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                  PDF · Word · 文本 · Markdown · 代码
                </span>
              </span>
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
            <p className="px-2 py-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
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
