import { useMemo, useState, type KeyboardEvent } from "react";
import type { Skill } from "../../lib/skills";
import { mentionCandidates } from "../../lib/skillMention";
import SkillMentionMenu from "../skills/SkillMentionMenu";
import SkillSlots from "../skills/SkillSlots";
import Button from "../ui/button";
import { Textarea } from "../ui/form";
import Icon from "../ui/Icon";
import Soon from "../ui/Soon";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  running: boolean;
  disabled?: boolean;
  /** 主态双行卡 / 专注 820 单行 / 展开 740 单行；三态共用同一输入控件 */
  variant?: "main" | "focus" | "expanded";
  skills: Skill[];
  selectedSkillIds: string[];
  onToggleSkill: (skill: Skill) => void;
};

const ghost = "inline-flex items-center gap-1 py-1 font-label text-label-sm text-light-outline dark:text-dark-outline";

/** 研究输入区：Enter 发送 / Shift+Enter 换行；@ 选择 Skill，附加文档待开放。 */
export default function ChatInput({
  value,
  onChange,
  onSend,
  onStop,
  running,
  disabled = false,
  variant = "main",
  skills,
  selectedSkillIds,
  onToggleSkill,
}: Props) {
  const inline = variant !== "main";
  const width = variant === "focus" ? "max-w-[820px]" : variant === "expanded" ? "max-w-[740px]" : "max-w-[800px]";
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const candidates = useMemo(
    () => (mention ? mentionCandidates(skills, mention.query) : []),
    [mention, skills, selectedSkillIds],
  );

  const handleChange = (next: string) => {
    onChange(next);
    const match = next.match(/(?:^|\s)@([^\s@]*)$/);
    setMention(match ? { start: next.lastIndexOf("@"), query: match[1] } : null);
    setMentionIndex(0);
  };

  const pickMention = (skill: Skill) => {
    if (!mention) return;
    onChange(value.slice(0, mention.start) + value.slice(mention.start + 1 + mention.query.length));
    if (!selectedSkillIds.includes(skill.id)) onToggleSkill(skill);
    setMention(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        setMentionIndex((index) => (index + delta + candidates.length) % Math.max(1, candidates.length));
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (candidates[mentionIndex]) pickMention(candidates[mentionIndex]);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      onSend();
    }
  };

  return (
    <div className="shrink-0 border-t border-light-outline-variant bg-light-background px-gutter-xl py-gutter-md dark:border-dark-outline-variant dark:bg-dark-background">
      <div
        className={`relative mx-auto flex w-full ${width} rounded-md border border-light-outline-variant bg-light-surface transition-colors duration-state-change focus-within:border-light-primary dark:border-dark-outline-variant dark:bg-dark-surface dark:focus-within:border-dark-primary ${
          inline ? "flex-row items-center gap-gutter-md px-gutter-md py-gutter-sm" : "flex-col gap-gutter-sm p-gutter-md"
        }`}
      >
        {/* 聚焦态由外层卡片的 focus-within 主色边框表达（Textarea bare 变体） */}
        <SkillSlots skills={skills} selectedIds={selectedSkillIds} onRemove={onToggleSkill} />
        <Textarea
          variant="bare"
          value={value}
          rows={inline ? 1 : 2}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={running || disabled}
          placeholder={disabled ? "正在准备会话…" : "输入研究问题，输入 @ 选择 Skill，或粘贴链接…"}
          className={inline ? "font-body text-body-sm" : "font-body text-body-md"}
        />
        {mention && (
          <SkillMentionMenu
            skills={candidates}
            selectedIds={selectedSkillIds}
            query={mention.query}
            activeIndex={mentionIndex}
            onPick={pickMention}
          />
        )}

        <div className={`${inline ? "shrink-0" : "border-t border-light-outline-variant pt-1 dark:border-dark-outline-variant"} flex items-center justify-between gap-gutter-md`}>
          {!inline && (
            <div className="flex items-center gap-gutter-md">
              <Soon tip="附加文档随后开放">
                <span className={ghost}>
                  <Icon name="attach_file" size={16} />
                  附加文档
                </span>
              </Soon>
              <Soon tip="@ 引用知识库随后开放">
                <span className={ghost}>
                  <Icon name="alternate_email" size={16} />
                  引用知识库
                </span>
              </Soon>
            </div>
          )}
          {running ? (
            <Button variant="secondary" size="sm" className="shrink-0 gap-1" onClick={onStop}>
              <Icon name="stop" size={15} />
              停止
            </Button>
          ) : (
            <Button variant="primary" size="sm" className="shrink-0 gap-1" onClick={onSend} disabled={disabled || !value.trim()}>
              发送
              {!inline && <Icon name="arrow_upward" size={15} />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
