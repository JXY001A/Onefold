import {
  useMemo,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import type { KnowledgeCategory, KnowledgePageSummary } from "../lib/knowledge";
import {
  MENTION_ROOT_KNOWLEDGE,
  MENTION_ROOT_PUBLIC_KNOWLEDGE,
  MENTION_ROOT_SKILLS,
  buildMentionRows,
  type MentionRow,
} from "../lib/mentionTree";
import type { Skill } from "../lib/skills";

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
  knowledgePages?: KnowledgePageSummary[];
  knowledgeCategories?: KnowledgeCategory[];
  publicKnowledgePages?: KnowledgePageSummary[];
  publicKnowledgeCategories?: KnowledgeCategory[];
  selectedKnowledgeIds?: string[];
  onPickKnowledge?: (page: KnowledgePageSummary) => void;
};

export type MentionState = { start: number; query: string };

const defaultExpanded = () =>
  new Set<string>([MENTION_ROOT_SKILLS, MENTION_ROOT_KNOWLEDGE, MENTION_ROOT_PUBLIC_KNOWLEDGE]);

/** 输入区交互控制：@ 级联树菜单、中文输入法保护、粘贴与拖拽附件。 */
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
  knowledgePages = [],
  knowledgeCategories = [],
  publicKnowledgePages = [],
  publicKnowledgeCategories = [],
  onPickKnowledge,
}: Options) {
  const [mention, setMention] = useState<MentionState | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [expanded, setExpanded] = useState<Set<string>>(defaultExpanded);
  const [dragging, setDragging] = useState(false);

  const rows = useMemo(
    () =>
      mention
        ? buildMentionRows({
            skills,
            pages: knowledgePages,
            categories: knowledgeCategories,
            publicPages: publicKnowledgePages,
            publicCategories: publicKnowledgeCategories,
            query: mention.query,
            expanded,
          })
        : [],
    [mention, skills, knowledgePages, knowledgeCategories, publicKnowledgePages, publicKnowledgeCategories, expanded],
  );
  const activeIndex = Math.min(mentionIndex, Math.max(0, rows.length - 1));

  const closeMention = () => setMention(null);

  const handleChange = (next: string) => {
    const limited = next.slice(0, maxChars);
    onChange(limited);
    const match = limited.match(/(?:^|\s)@([^\s@]*)$/);
    if (match) {
      if (!mention) setExpanded(defaultExpanded());
      setMention({ start: limited.lastIndexOf("@"), query: match[1] });
    } else {
      setMention(null);
    }
    setMentionIndex(0);
  };

  const clearMentionText = () => {
    if (!mention) return;
    onChange(value.slice(0, mention.start) + value.slice(mention.start + 1 + mention.query.length));
    setMention(null);
  };

  const toggleFolder = (id: string) => {
    if (mention?.query.trim()) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pickRow = (row: MentionRow) => {
    if (!mention) return;
    if (row.kind === "folder") {
      toggleFolder(row.id);
      return;
    }
    clearMentionText();
    if (row.kind === "skill") {
      if (!selectedSkillIds.includes(row.skill.id)) onToggleSkill(row.skill);
    } else {
      onPickKnowledge?.(row.page);
    }
  };

  const openMention = () => {
    if (locked) return;
    const prefix = value && !/\s$/.test(value) ? " " : "";
    const next = (value + prefix + "@").slice(0, maxChars);
    onChange(next);
    setExpanded(defaultExpanded());
    setMention({ start: next.length - 1, query: "" });
    setMentionIndex(0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 中文/日文输入法组合态下 Enter 只用于确认候选词，不能发送或选中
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
        setMentionIndex((index) => (index + delta + rows.length) % Math.max(1, rows.length));
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const current = rows[activeIndex];
        if (current?.kind === "folder") {
          event.preventDefault();
          if (event.key === "ArrowRight" && !current.expanded) toggleFolder(current.id);
          if (event.key === "ArrowLeft" && current.expanded) toggleFolder(current.id);
        }
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        const current = rows[activeIndex];
        if (current) pickRow(current);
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
    mentionIndex: activeIndex,
    rows,
    pickRow,
    openMention,
    dragging,
    handleChange,
    handleKeyDown,
    handlePaste,
    dragOver,
    dragLeave,
    drop,
    closeMention,
  };
}
