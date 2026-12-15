import type { AttachmentStatus, PendingAttachment } from "../../lib/attachments";
import { fileIcon, fileKind, fileSize, previewKindLabel } from "../../lib/files";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import SelectableRow from "../ui/selectable-row";

type Props = {
  item: PendingAttachment;
  onRemove: (localId: string) => void;
};

const STATUS_META: Record<
  AttachmentStatus,
  { text: string; icon: string; tone: string; spin?: boolean }
> = {
  uploading: { text: "上传中", icon: "progress_activity", tone: "text-light-primary dark:text-dark-primary", spin: true },
  uploaded: { text: "解析中", icon: "progress_activity", tone: "text-light-primary dark:text-dark-primary", spin: true },
  parsing: { text: "解析中", icon: "progress_activity", tone: "text-light-primary dark:text-dark-primary", spin: true },
  ready: { text: "已就绪", icon: "check_circle", tone: "text-light-primary dark:text-dark-primary" },
  failed: { text: "失败", icon: "error", tone: "text-light-error dark:text-dark-error" },
};

/** 单条待发送附件：图片缩略图 / 文件图标、上传解析状态、预览与移除。 */
export default function AttachmentChip({ item, onRemove }: Props) {
  const openFile = useWorkspace((state) => state.openFile);
  const ready = Boolean(item.attachmentId) && item.status === "ready";
  const failed = item.status === "failed";
  const image = fileKind(item.file) === "image";
  const thumb = item.localPreviewUrl || (image ? item.file.preview_url : "");
  const status = STATUS_META[item.status];

  return (
    <div
      className={`flex max-w-full items-center gap-1 rounded-md border bg-light-surface-container-low p-1 pr-1.5 sm:max-w-[280px] dark:bg-dark-surface-container-low ${
        failed
          ? "border-light-error/60 dark:border-dark-error/60"
          : "border-light-outline-variant dark:border-dark-outline-variant"
      }`}
    >
      <SelectableRow
        selected={false}
        disabled={!ready}
        ariaLabel={ready ? `预览 ${item.file.name}` : item.file.name}
        onSelect={() => {
          if (ready) openFile(item.file);
        }}
        className="flex min-w-0 flex-1 items-center gap-gutter-sm rounded-sm px-1 py-0.5"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
          {thumb ? (
            <img src={thumb} alt="" className="h-full w-full object-cover" />
          ) : (
            <Icon name={fileIcon(item.file.mime)} size={18} className="text-light-primary dark:text-dark-primary" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-label text-label-sm text-light-on-surface dark:text-dark-on-surface" title={item.file.name}>
            {item.file.name}
          </span>
          {failed && item.error ? (
            <span className="truncate font-label text-label-sm text-light-error dark:text-dark-error" title={item.error}>
              {item.error}
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
              <span className="shrink-0">{previewKindLabel(item.file)} · {fileSize(item.file.size)}</span>
              <span className={`flex shrink-0 items-center gap-0.5 font-label ${status.tone}`}>
                <Icon name={status.icon} size={12} className={status.spin ? "of-spin" : ""} />
                {status.text}
              </span>
            </span>
          )}
        </span>
      </SelectableRow>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`移除 ${item.file.name}`}
        title="移除附件"
        onClick={() => onRemove(item.localId)}
        className="!h-6 !w-6 shrink-0 text-light-outline dark:text-dark-outline"
      >
        <Icon name="close" size={14} />
      </Button>
    </div>
  );
}
