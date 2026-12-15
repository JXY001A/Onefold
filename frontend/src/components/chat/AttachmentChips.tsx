import type { PendingAttachment } from "../../lib/attachments";
import AttachmentChip from "./AttachmentChip";

type Props = {
  attachments: PendingAttachment[];
  onRemove: (localId: string) => void;
};

/** 输入区待发送附件列表：图片缩略图/文件卡、上传解析状态与移除。 */
export default function AttachmentChips({ attachments, onRemove }: Props) {
  if (attachments.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-gutter-sm">
      {attachments.map((item) => (
        <AttachmentChip key={item.localId} item={item} onRemove={onRemove} />
      ))}
    </div>
  );
}
