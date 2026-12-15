import {
  useMemo,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import type { Skill } from "../lib/skills";
import { mentionCandidates } from "../lib/skillMention";

type Options = {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onAddFiles: (files: File[]) => void;
  skills: Skill[];
  selectedSkillIds: string[];
  onToggleSkill: (skill: Skill) => void;
  locked: boolean;
  canAttach: boolean;
  maxChars: number;
};

export type MentionState = { start: number; query: string };

/** 输入区交互控制：@ Skill 菜单、中文输入法保护、粘贴与拖拽附件。 */
export function useChatComposer({
  value,
  onChange,
  onSend,
  onAddFiles,
  skills,
  selectedSkillIds,
  onToggleSkill,
  locked,
  canAttach,
  maxChars,
}: Options) {
  const [mention, setMention] = useState<MentionState | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const candidates = useMemo(
    () => (mention ? mentionCandidates(skills, mention.query) : []),
    [mention, skills],
  );

  const closeMention = () => setMention(null);

  const handleChange = (next: string) => {
    const limited = next.slice(0, maxChars);
    onChange(limited);
    const match = limited.match(/(?:^|\s)@([^\s@]*)$/);
    setMention(match ? { start: limited.lastIndexOf("@"), query: match[1] } : null);
    setMentionIndex(0);
  };

  const pickMention = (skill: Skill) => {
    if (!mention) return;
    onChange(value.slice(0, mention.start) + value.slice(mention.start + 1 + mention.query.length));
    if (!selectedSkillIds.includes(skill.id)) onToggleSkill(skill);
    setMention(null);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 中文/日文输入法组合态下 Enter 只用于确认候选词，不能发送或选中 Skill
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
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
      setMention(null);
      onSend();
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files ?? []);
    if (!files.length) return;
    event.preventDefault();
    if (locked || !canAttach) return;
    onAddFiles(files);
  };

  const dragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    if (locked || !canAttach) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };

  const dragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  };

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (locked || !canAttach) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length) onAddFiles(files);
  };

  return {
    mention,
    mentionIndex,
    candidates,
    dragging,
    handleChange,
    pickMention,
    handleKeyDown,
    handlePaste,
    dragOver,
    dragLeave,
    drop,
    closeMention,
  };
}
