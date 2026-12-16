import type { Skill } from "../../lib/skills";
import AttachFileButton from "./AttachFileButton";
import SkillPickerMenu from "../skills/SkillPickerMenu";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  locked: boolean;
  running: boolean;
  canAttach: boolean;
  canSend: boolean;
  sendTitle?: string;
  valueLength: number;
  maxChars: number;
  skills: Skill[];
  selectedSkillIds: string[];
  onToggleSkill: (skill: Skill) => void;
  onAddFiles: (files: File[]) => void;
  onOpenKnowledge: () => void;
  onSend: () => void;
  onStop: () => void;
};

const GHOST_ACTION =
  "inline-flex items-center gap-1 py-1 font-label text-label-sm text-light-outline dark:text-dark-outline";

/** 输入卡底部工具栏：附件 / Skill / 知识库，以及字数、发送与停止按钮。 */
export default function ComposerToolbar({
  locked,
  running,
  canAttach,
  canSend,
  sendTitle,
  valueLength,
  maxChars,
  skills,
  selectedSkillIds,
  onToggleSkill,
  onAddFiles,
  onOpenKnowledge,
  onSend,
  onStop,
}: Props) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-t border-light-outline-variant px-gutter-md py-gutter-sm dark:border-dark-outline-variant">
      <div className="flex min-w-0 flex-wrap items-center gap-gutter-xs">
        <AttachFileButton onFiles={onAddFiles} disabled={locked} canAttach={canAttach} />
        <SkillPickerMenu
          skills={skills}
          selectedIds={selectedSkillIds}
          onToggle={onToggleSkill}
          disabled={locked}
        />
        <Button
          variant="ghost"
          size="sm"
          onClick={onOpenKnowledge}
          disabled={locked}
          className={`!h-auto !px-1 !py-1 ${GHOST_ACTION}`}
          title="@ 引用个人知识页"
        >
          <Icon name="alternate_email" size={15} />
          知识页
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-gutter-sm">
        {valueLength > 0 && (
          <span
            className={`font-mono text-mono-sm tabular-nums ${
              valueLength >= maxChars
                ? "text-light-warning dark:text-dark-warning"
                : "text-light-outline dark:text-dark-outline"
            }`}
          >
            {valueLength}/{maxChars}
          </span>
        )}
        {running ? (
          <Button
            variant="secondary"
            size="sm"
            aria-label="停止生成"
            title="停止生成"
            className="w-24 shrink-0 justify-center gap-1 border-light-error/45 bg-light-error/10 text-light-error hover:bg-light-error/15 dark:border-dark-error/45 dark:bg-dark-error/10 dark:text-dark-error dark:hover:bg-dark-error/15"
            onClick={onStop}
          >
            <Icon name="stop" size={14} filled />
            停止
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            className="w-24 shrink-0 justify-center gap-1"
            onClick={onSend}
            disabled={!canSend}
            title={sendTitle}
          >
            <Icon name="arrow_upward" size={15} />
            发送
          </Button>
        )}
      </div>
    </div>
  );
}
