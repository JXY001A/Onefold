import { useEffect, useRef } from "react";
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
  /** 游客配额：展示在输入底座下方辅助行，不再单独占一行 */
  quota?: { used: number; limit: number; exhausted: boolean } | null;
};

/** 研究输入区：上下文引用芯片 + 自适应正文 + 工具栏 + 底部辅助提示行。 */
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
  quota = null,
}: Props) {
  const inline = variant !== "main";
  const width = variant === "focus" ? "max-w-[820px]" : variant === "expanded" ? "max-w-[740px]" : "max-w-[800px]";
  const locked = running || disabled;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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

  // 正文随内容纵向自适应撑开，超过上限后内部滚动，底部工具栏始终贴底对齐
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxHeight = inline ? 120 : 220;
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [value, inline]);

  const cardTone = composer.dragging
    ? "border-dashed border-light-primary dark:border-dark-primary"
    : "border-light-composer-border focus-within:border-light-composer-focus focus-within:shadow-composer-focus dark:border-dark-composer-border dark:focus-within:border-dark-composer-focus dark:focus-within:shadow-composer-focus-dark";

  return (
    <div className="shrink-0 bg-light-surface px-gutter-xl pb-gutter-lg pt-gutter-sm dark:bg-dark-background">
      <div className={`mx-auto w-full ${width}`}>
        <div
          onDragOver={composer.dragOver}
          onDragLeave={composer.dragLeave}
          onDrop={composer.drop}
          className={`relative flex w-full flex-col rounded-composer border bg-light-surface shadow-composer transition-[border-color,box-shadow] duration-state-change dark:bg-dark-surface dark:shadow-composer-dark ${
            inline ? "gap-1.5 px-4 py-2.5" : "min-h-[118px] gap-2.5 px-[18px] pb-3 pt-4"
          } ${cardTone} ${disabled && !running ? "opacity-70" : ""}`}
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
            ref={textareaRef}
            variant="bare"
            value={value}
            maxLength={MAX_MESSAGE_CHARS}
            rows={1}
            onChange={(event) => composer.handleChange(event.target.value)}
            onKeyDown={composer.handleKeyDown}
            onPaste={composer.handlePaste}
            disabled={locked}
            placeholder={placeholder}
            className={`overflow-y-auto ${
              inline ? "min-h-[24px] text-body-sm leading-6" : "min-h-[44px] text-[16px] leading-[1.65]"
            }`}
          />

          {composer.mention && (
            <KnowledgeMentionMenu
              rows={composer.rows}
              selectedSkillIds={selectedSkillIds}
              selectedKnowledgeIds={selectedKnowledge.map((page) => page.id)}
              query={composer.mention.query}
              onPick={composer.pickRow}
              onDismiss={composer.dismissMention}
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
          quota={quota}
        />
      </div>
    </div>
  );
}
