import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import type { KnowledgeCategory, KnowledgePageSummary } from "../lib/knowledge";
import {
  MENTION_ROOT_KNOWLEDGE,
  MENTION_ROOT_PUBLIC_KNOWLEDGE,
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

const defaultExpanded = () => new Set<string>([MENTION_ROOT_KNOWLEDGE, MENTION_ROOT_PUBLIC_KNOWLEDGE]);

/** 输入区交互控制：@ 引用选择菜单（Skill + 知识页树）、中文输入法保护、粘贴与拖拽附件。 */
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
  const [expanded, setExpanded] = useState<Set<string>>(defaultExpanded);
  const [dragging, setDragging] = useState(false);
  // 记录被手动关闭（点击外部 / Esc）的 @ 位置：继续在该 token 后输入时不反复弹窗
  const dismissedAtRef = useRef<number | null>(null);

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

  const closeMention = useCallback(() => {
    dismissedAtRef.current = null;
    setMention(null);
  }, []);

  /** 点击弹窗外或按 Esc 关闭：保留输入框里的 @ 文本，并记住该位置不再自动唤起。 */
  const dismissMention = useCallback(() => {
    dismissedAtRef.current = mention?.start ?? null;
    setMention(null);
  }, [mention]);

  const handleChange = (next: string) => {
    const limited = next.slice(0, maxChars);
    onChange(limited);
    // 任意位置的 @ 都可唤起引用浮层：仅要求 @ 后到结尾不含空白或新的 @
    const start = limited.lastIndexOf("@");
    const tail = start >= 0 ? limited.slice(start + 1) : null;
    const match = tail !== null && !/[\s@]/.test(tail) ? tail : null;
    if (match !== null) {
      if (dismissedAtRef.current === start) return;
      if (!mention) setExpanded(defaultExpanded());
      setMention({ start, query: match });
    } else {
      dismissedAtRef.current = null;
      setMention(null);
    }
  };

  const clearMentionText = () => {
    if (!mention) return;
    dismissedAtRef.current = null;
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
    dismissedAtRef.current = null;
    const prefix = value && !/\s$/.test(value) ? " " : "";
    const next = (value + prefix + "@").slice(0, maxChars);
    onChange(next);
    setExpanded(defaultExpanded());
    setMention({ start: next.length - 1, query: "" });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // 中文/日文输入法组合态下 Enter 只用于确认候选词，不能发送
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (mention && event.key === "Escape") {
      event.preventDefault();
      dismissMention();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      closeMention();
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
    rows,
    pickRow,
    openMention,
    closeMention,
    dismissMention,
    dragging,
    handleChange,
    handleKeyDown,
    handlePaste,
    dragOver,
    dragLeave,
    drop,
  };
}
