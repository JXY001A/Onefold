import type { AttachmentStatus, PendingAttachment } from "../../lib/attachments";
import { fileIcon, fileKind } from "../../lib/files";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import SelectableRow from "../ui/selectable-row";

type Props = {
  item: PendingAttachment;
  onRemove: (localId: string) => void;
};

const STATUS_META: Record<AttachmentStatus, { icon: string; spin?: boolean; failed?: boolean }> = {
  uploading: { icon: "progress_activity", spin: true },
  uploaded: { icon: "progress_activity", spin: true },
  parsing: { icon: "progress_activity", spin: true },
  ready: { icon: "check_circle" },
  failed: { icon: "error", failed: true },
};

/** 单条待发送附件：文档语义芯片，保留就绪预览、上传解析状态与移除。 */
export default function AttachmentChip({ item, onRemove }: Props) {
  const openFile = useWorkspace((state) => state.openFile);
  const ready = Boolean(item.attachmentId) && item.status === "ready";
  const failed = item.status === "failed";
  const image = fileKind(item.file) === "image";
  const thumb = item.localPreviewUrl || (image ? item.file.preview_url : "");
  const status = STATUS_META[item.status];
  const chipTone = failed
    ? "bg-light-error/10 text-light-error-strong dark:bg-dark-error/10 dark:text-dark-error"
    : "bg-light-chip-doc-bg text-light-chip-doc-fg dark:bg-dark-chip-doc-bg dark:text-dark-chip-doc-fg";

  return (
    <span
      title={failed && item.error ? `${item.file.name}：${item.error}` : item.file.name}
      className={`inline-flex h-[26px] max-w-[280px] items-center rounded font-label text-[12.5px] font-medium leading-none ${chipTone}`}
    >
      <SelectableRow
        selected={false}
        disabled={!ready}
        ariaLabel={ready ? `预览 ${item.file.name}` : item.file.name}
        onSelect={() => {
          if (ready) openFile(item.file);
        }}
        className="flex min-w-0 items-center gap-1.5 py-1 pl-2 pr-1"
      >
        {thumb ? (
          <img src={thumb} alt="" className="h-4 w-4 shrink-0 rounded-[3px] object-cover" />
        ) : (
          <Icon name={fileIcon(item.file.mime)} size={13} className="shrink-0" />
        )}
        <span className="max-w-[170px] truncate">{item.file.name}</span>
        {status.spin && <Icon name={status.icon} size={12} className="shrink-0 of-spin" />}
        {failed && <Icon name="error" size={12} className="shrink-0" />}
      </SelectableRow>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`移除 ${item.file.name}`}
        title="移除附件"
        onClick={() => onRemove(item.localId)}
        className="!mr-1 !h-4 !w-4 shrink-0 !rounded-sm !p-0 !text-current opacity-70 hover:!bg-black/5 hover:!text-current hover:opacity-100 dark:hover:!bg-white/10"
      >
        <Icon name="close" size={11} />
      </Button>
    </span>
  );
}
