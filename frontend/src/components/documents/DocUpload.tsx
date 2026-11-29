import Icon from "../ui/Icon";
import { FileDrop, FilePickerButton } from "../ui/file-drop";

const ACCEPT = ".pdf,.md,.markdown,.txt";

/** 上传按钮：默认页头主色；拖拽区内使用白底「选择文件」（统一 FilePickerButton）。 */
export function UploadButton({
  onFile,
  disabled = false,
  label = "上传至个人知识库",
  primary = false,
}: {
  onFile: (file: File) => void;
  disabled?: boolean;
  label?: string;
  primary?: boolean;
}) {
  return (
    <FilePickerButton
      onFile={onFile}
      disabled={disabled}
      accept={ACCEPT}
      variant={primary ? "primary" : "secondary"}
      className="gap-1.5"
    >
      <Icon name="upload_file" size={16} />
      {label}
    </FilePickerButton>
  );
}

/** 拖拽上传区：复用现有单文件上传接口，不新增后端能力。
 * 整块区域可点击/键盘操作，拖拽态由 data-dragging 驱动（FileDrop 统一行为）。 */
export default function DocUpload({ onFile, disabled = false }: { onFile: (file: File) => void; disabled?: boolean }) {
  return (
    <FileDrop
      onFile={onFile}
      disabled={disabled}
      accept={ACCEPT}
      className={`flex flex-wrap items-center gap-gutter-md rounded border border-dashed px-gutter-md py-gutter-md border-light-outline-variant bg-light-surface data-[dragging=true]:border-light-primary data-[dragging=true]:bg-light-primary-container/40 dark:border-dark-outline-variant dark:bg-dark-surface dark:data-[dragging=true]:border-dark-primary dark:data-[dragging=true]:bg-dark-primary-container/40 ${
        disabled ? "cursor-not-allowed opacity-60" : ""
      }`}
    >
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded bg-light-surface-container-high text-light-primary dark:bg-dark-surface-container-high dark:text-dark-primary">
        <Icon name="upload_file" size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">拖拽 PDF / Markdown / TXT 至此，或选择本地文件</p>
        <p className="mt-0.5 font-label text-label-sm text-light-outline dark:text-dark-outline">流水线：上传 → 解析 → Embedding → Ready</p>
      </div>
      {/* 视觉按钮：整块区域已是唯一交互入口，此处不再嵌套可交互控件 */}
      <span className="pointer-events-none inline-flex items-center gap-1.5 rounded border border-light-outline-variant px-gutter-md py-2 font-label text-label-md text-light-on-surface dark:border-dark-outline-variant dark:text-dark-on-surface">
        <Icon name="upload_file" size={16} />
        选择文件
      </span>
    </FileDrop>
  );
}
