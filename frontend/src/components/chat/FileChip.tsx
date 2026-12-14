import type { FileRef } from "../../lib/files";
import { fileIcon } from "../../lib/files";
import { useWorkspace } from "../../store/workspace";
import Icon from "../ui/Icon";

/** 正文里的文件引用：点击打开右侧预览 tab。 */
export default function FileChip({ file }: { file: FileRef }) {
  const openFile = useWorkspace((s) => s.openFile);
  return (
    <button
      type="button"
      onClick={() => openFile(file)}
      title={`打开 ${file.name}`}
      className="mx-0.5 inline-flex max-w-[260px] align-baseline items-center gap-1 rounded border border-light-outline-variant bg-light-surface-container-low px-1.5 py-0.5 font-label text-label-sm text-light-primary hover:border-light-primary dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-primary dark:hover:border-dark-primary"
    >
      <Icon name={fileIcon(file.mime)} size={13} className="shrink-0" />
      <span className="truncate">{file.name}</span>
    </button>
  );
}
