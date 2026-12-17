import type { PendingAttachment } from "../../lib/attachments";
import AttachmentChip from "./AttachmentChip";

type Props = {
  attachments: PendingAttachment[];
  onRemove: (localId: string) => void;
};

/** 输入区待发送附件列表：与 Skill / 知识页统一为紧凑语义芯片。 */
export default function AttachmentChips({ attachments, onRemove }: Props) {
  if (attachments.length === 0) return null;
  return (
    <span className="contents">
      {attachments.map((item) => (
        <AttachmentChip key={item.localId} item={item} onRemove={onRemove} />
      ))}
    </span>
  );
}
