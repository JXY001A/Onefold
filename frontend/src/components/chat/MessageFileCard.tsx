import type { FileRef } from "../../lib/files";
import { fileIcon, fileSize, previewKindLabel } from "../../lib/files";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";

/** 消息内的文件交互组件：只负责展示与触发打开右侧预览 tab。 */
export default function MessageFileCard({ file }: { file: FileRef }) {
  const openFile = useWorkspace((s) => s.openFile);
  return (
    <div className="flex w-full items-center gap-2 rounded-md border border-light-outline-variant bg-light-surface-container-low px-3 py-2 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
      <button
        type="button"
        onClick={() => openFile(file)}
        className="flex min-w-0 flex-1 items-center gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-light-surface-container-high text-light-primary dark:bg-dark-surface-container-high dark:text-dark-primary">
          <Icon name={fileIcon(file.mime)} size={18} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            {file.name}
          </span>
          <span className="truncate font-mono text-mono-sm text-light-outline dark:text-dark-outline">
            {previewKindLabel(file)} · {fileSize(file.size)}
          </span>
        </span>
      </button>
      <Button
        variant="secondary"
        size="xs"
        onClick={() => openFile(file)}
        className="shrink-0"
      >
        预览
      </Button>
      <a
        href={file.download_url}
        download={file.name}
        className="shrink-0 rounded-sm px-2 py-0.5 font-label text-label-sm text-light-primary underline-offset-2 hover:underline dark:text-dark-primary"
      >
        下载
      </a>
    </div>
  );
}
