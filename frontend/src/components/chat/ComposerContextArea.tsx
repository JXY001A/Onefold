import { ATTACHMENT_MAX_COUNT, ATTACHMENT_MAX_MB, type PendingAttachment } from "../../lib/attachments";
import type { Skill } from "../../lib/skills";
import SkillSlots from "../skills/SkillSlots";
import AttachmentChips from "./AttachmentChips";
import Icon from "../ui/Icon";

type Props = {
  skills: Skill[];
  selectedSkillIds: string[];
  onToggleSkill: (skill: Skill) => void;
  attachments: PendingAttachment[];
  onRemoveAttachment: (localId: string) => void;
  dragging: boolean;
};

/** 输入卡顶部上下文区与拖拽浮层：已选 Skill + 待发送附件。 */
export default function ComposerContextArea({
  skills,
  selectedSkillIds,
  onToggleSkill,
  attachments,
  onRemoveAttachment,
  dragging,
}: Props) {
  return (
    <>
      {(attachments.length > 0 || selectedSkillIds.length > 0) && (
        <div className="flex flex-col gap-gutter-sm px-gutter-md pt-gutter-md">
          {selectedSkillIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">
                已选 Skill
              </span>
              <SkillSlots skills={skills} selectedIds={selectedSkillIds} onRemove={onToggleSkill} />
            </div>
          )}
          <AttachmentChips attachments={attachments} onRemove={onRemoveAttachment} />
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-1 rounded-md border border-dashed border-light-primary bg-light-primary-container/90 text-light-on-primary-container dark:border-dark-primary dark:bg-dark-primary-container/90 dark:text-dark-on-primary-container">
          <Icon name="upload_file" size={22} />
          <span className="font-label text-label-md">松开添加图片或文档</span>
          <span className="font-label text-label-sm opacity-80">
            最多 {ATTACHMENT_MAX_COUNT} 个，单文件 ≤ {ATTACHMENT_MAX_MB}MB
          </span>
        </div>
      )}
    </>
  );
}
