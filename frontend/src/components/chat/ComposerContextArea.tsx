import { ATTACHMENT_MAX_COUNT, ATTACHMENT_MAX_MB, type PendingAttachment } from "../../lib/attachments";
import type { KnowledgePageSummary } from "../../lib/knowledge";
import type { Skill } from "../../lib/skills";
import Button from "../ui/button";
import SkillSlots from "../skills/SkillSlots";
import AttachmentChips from "./AttachmentChips";
import Icon from "../ui/Icon";

type Props = {
  skills: Skill[];
  selectedSkillIds: string[];
  onToggleSkill: (skill: Skill) => void;
  knowledge: KnowledgePageSummary[];
  onRemoveKnowledge: (pageId: string) => void;
  attachments: PendingAttachment[];
  onRemoveAttachment: (localId: string) => void;
  dragging: boolean;
};

/** 输入卡顶部上下文区与拖拽浮层：文档 / Skill / 知识页统一为语义芯片。 */
export default function ComposerContextArea({
  skills,
  selectedSkillIds,
  onToggleSkill,
  knowledge,
  onRemoveKnowledge,
  attachments,
  onRemoveAttachment,
  dragging,
}: Props) {
  return (
    <>
      {(attachments.length > 0 || selectedSkillIds.length > 0 || knowledge.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <AttachmentChips attachments={attachments} onRemove={onRemoveAttachment} />
          <SkillSlots skills={skills} selectedIds={selectedSkillIds} onRemove={onToggleSkill} />
          {knowledge.map((page) => (
            <span
              key={page.id}
              className="inline-flex h-[26px] max-w-[260px] items-center gap-1.5 rounded bg-light-chip-knowledge-bg pl-2 pr-1 font-label text-[12.5px] font-medium leading-none text-light-chip-knowledge-fg dark:bg-dark-chip-knowledge-bg dark:text-dark-chip-knowledge-fg"
            >
              <Icon name="menu_book" size={13} className="shrink-0" />
              <span className="truncate">{page.title}</span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`移除引用 ${page.title}`}
                onClick={() => onRemoveKnowledge(page.id)}
                className="!h-4 !w-4 shrink-0 !rounded-sm !p-0 !text-current opacity-70 hover:!bg-black/5 hover:!text-current hover:opacity-100 dark:hover:!bg-white/10"
              >
                <Icon name="close" size={11} />
              </Button>
            </span>
          ))}
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-1 rounded-composer border border-dashed border-light-primary bg-light-primary-container/95 text-light-on-primary-container dark:border-dark-primary dark:bg-dark-primary-container/95 dark:text-dark-on-primary-container">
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
