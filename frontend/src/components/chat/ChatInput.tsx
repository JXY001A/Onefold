import type { RunActivity as RunActivityState } from "../../lib/activity";
import type { PendingAttachment } from "../../lib/attachments";
import { MAX_MESSAGE_CHARS } from "../../lib/chat";
import { attachmentProgress, composerPlaceholder, composerSendTitle } from "../../lib/composerState";
import type { KnowledgeCategory, KnowledgePageSummary } from "../../lib/knowledge";
import type { Skill } from "../../lib/skills";
import { useChatComposer } from "../../hooks/useChatComposer";
import KnowledgeMentionMenu from "../knowledge/KnowledgeMentionMenu";
import { Textarea } from "../ui/form";
import ComposerContextArea from "./ComposerContextArea";
import ComposerHint from "./ComposerHint";
import ComposerToolbar from "./ComposerToolbar";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  running: boolean;
  disabled?: boolean;
  disabledReason?: string;
  variant?: "main" | "focus" | "expanded";
  skills: Skill[];
  selectedSkillIds: string[];
  onToggleSkill: (skill: Skill) => void;
  attachments: PendingAttachment[];
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (localId: string) => void;
  activity?: RunActivityState | null;
  canAttach: boolean;
  knowledgePages?: KnowledgePageSummary[];
  knowledgeCategories?: KnowledgeCategory[];
  publicKnowledgePages?: KnowledgePageSummary[];
  publicKnowledgeCategories?: KnowledgeCategory[];
  selectedKnowledge?: KnowledgePageSummary[];
  onPickKnowledge?: (page: KnowledgePageSummary) => void;
  onRemoveKnowledge?: (pageId: string) => void;
};

/** 研究输入区：上下文区 + 正文 + 工具栏 + 提示行；支持附件拖拽/粘贴、@ Skill 与统一运行状态。 */
export default function ChatInput({
  value,
  onChange,
  onSend,
  onStop,
  running,
  disabled = false,
  disabledReason,
  variant = "main",
  skills,
  selectedSkillIds,
  onToggleSkill,
  attachments,
  onAddFiles,
  onRemoveAttachment,
  activity = null,
  canAttach,
  knowledgePages = [],
  knowledgeCategories = [],
  publicKnowledgePages = [],
  publicKnowledgeCategories = [],
  selectedKnowledge = [],
  onPickKnowledge,
  onRemoveKnowledge,
}: Props) {
  const inline = variant !== "main";
  const width = variant === "focus" ? "max-w-[820px]" : variant === "expanded" ? "max-w-[740px]" : "max-w-[800px]";
  const locked = running || disabled;
  const { uploadingCount, failedCount, readyCount, blocked } = attachmentProgress(attachments);
  const canSend = !locked && !blocked && (Boolean(value.trim()) || readyCount > 0 || selectedKnowledge.length > 0);
  const sendTitle = composerSendTitle(locked, failedCount, uploadingCount, canSend);

  const composer = useChatComposer({
    value,
    onChange,
    onSend,
    onAddFiles,
    skills,
    selectedSkillIds,
    onToggleSkill,
    locked,
    canAttach,
    maxChars: MAX_MESSAGE_CHARS,
    knowledgePages,
    knowledgeCategories,
    publicKnowledgePages,
    publicKnowledgeCategories,
    selectedKnowledgeIds: selectedKnowledge.map((page) => page.id),
    onPickKnowledge,
  });

  const placeholder = composerPlaceholder(locked, running, disabledReason);

  const cardTone = composer.dragging
    ? "border-dashed border-light-primary bg-light-primary-container/30 dark:border-dark-primary dark:bg-dark-primary-container/30"
    : running
      ? "border-light-primary/40 dark:border-dark-primary/40"
      : "border-light-outline-variant focus-within:border-light-primary dark:border-dark-outline-variant dark:focus-within:border-dark-primary";

  return (
    <div className="shrink-0 border-t border-light-outline-variant bg-light-background px-gutter-xl py-gutter-md dark:border-dark-outline-variant dark:bg-dark-background">
      <div className={`mx-auto w-full ${width}`}>
        <div
          onDragOver={composer.dragOver}
          onDragLeave={composer.dragLeave}
          onDrop={composer.drop}
          className={`relative flex w-full flex-col rounded-md border bg-light-surface transition-colors duration-state-change dark:bg-dark-surface ${cardTone} ${
            disabled && !running ? "opacity-70" : ""
          }`}
        >
          <ComposerContextArea
            skills={skills}
            selectedSkillIds={selectedSkillIds}
            onToggleSkill={onToggleSkill}
            knowledge={selectedKnowledge}
            onRemoveKnowledge={onRemoveKnowledge ?? (() => undefined)}
            attachments={attachments}
            onRemoveAttachment={onRemoveAttachment}
            dragging={composer.dragging}
          />

          <Textarea
            variant="bare"
            value={value}
            maxLength={MAX_MESSAGE_CHARS}
            rows={inline ? 1 : 2}
            onChange={(event) => composer.handleChange(event.target.value)}
            onKeyDown={composer.handleKeyDown}
            onPaste={composer.handlePaste}
            disabled={locked}
            placeholder={placeholder}
            className={`px-gutter-md font-body text-light-on-surface placeholder:text-light-outline dark:text-dark-on-surface dark:placeholder:text-dark-outline ${
              inline ? "py-gutter-sm text-body-sm" : "py-gutter-md text-body-md"
            }`}
          />

          {composer.mention && (
            <KnowledgeMentionMenu
              rows={composer.rows}
              selectedSkillIds={selectedSkillIds}
              selectedKnowledgeIds={selectedKnowledge.map((page) => page.id)}
              query={composer.mention.query}
              activeIndex={composer.mentionIndex}
              onPick={composer.pickRow}
            />
          )}

          <ComposerToolbar
            locked={locked}
            running={running}
            canAttach={canAttach}
            canSend={canSend}
            sendTitle={sendTitle}
            valueLength={value.length}
            maxChars={MAX_MESSAGE_CHARS}
            skills={skills}
            selectedSkillIds={selectedSkillIds}
            onToggleSkill={onToggleSkill}
            onAddFiles={onAddFiles}
            onOpenKnowledge={composer.openMention}
            onSend={() => {
              composer.closeMention();
              onSend();
            }}
            onStop={onStop}
          />
        </div>

        <ComposerHint
          running={running}
          activity={activity}
          disabledReason={disabledReason}
          uploadingCount={uploadingCount}
          failedCount={failedCount}
          canAttach={canAttach}
          mentionOpen={Boolean(composer.mention)}
        />
      </div>
    </div>
  );
}
