import { useEffect, useRef } from "react";
import type { MentionRow } from "../../lib/mentionTree";
import Icon from "../ui/Icon";

type Props = {
  rows: MentionRow[];
  selectedSkillIds: string[];
  selectedKnowledgeIds: string[];
  query: string;
  activeIndex: number;
  onPick: (row: MentionRow) => void;
};

function FolderIcon({ row }: { row: Extract<MentionRow, { kind: "folder" }> }) {
  if (row.folderType === "skills") return <Icon name="extension" size={15} className="shrink-0 text-light-primary/80 dark:text-dark-primary/80" />;
  return (
    <Icon
      name={row.expanded ? "folder_open" : "folder"}
      size={16}
      className={
        row.folderType === "knowledge" || row.folderType === "public_knowledge"
          ? "shrink-0 text-light-primary/80 dark:text-dark-primary/80"
          : "shrink-0 text-light-outline dark:text-dark-outline"
      }
    />
  );
}

/** 输入框 @ 触发的级联树菜单：根目录为「技能 / 知识库」，知识库下按分类展开到文档。 */
export default function KnowledgeMentionMenu({ rows, selectedSkillIds, selectedKnowledgeIds, query, activeIndex, onPick }: Props) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>(`[data-mention-index="${activeIndex}"]`);
    active?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div className="absolute bottom-full left-0 right-0 z-40 mb-2 max-h-[340px] overflow-y-auto rounded-md border border-light-outline-variant bg-light-surface p-1 shadow-lg dark:border-dark-outline-variant dark:bg-dark-surface-container">
      <div className="sticky top-0 z-10 bg-light-surface px-2 py-1 font-mono text-mono-sm text-light-outline dark:bg-dark-surface-container dark:text-dark-outline">
        @ {query ? `“${query}”` : "选择 Skill 或知识页"}
      </div>
      <div ref={listRef} className="flex flex-col gap-0.5">
        {rows.length === 0 ? (
          <p className="px-2 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {query ? `没有匹配“${query}”的 Skill 或知识页` : "没有可引用的 Skill 或知识页"}
          </p>
        ) : (
          rows.map((row, index) => {
            const active = index === activeIndex;
            const base = `flex w-full items-center gap-1.5 rounded-sm py-1.5 pr-2 text-left font-label transition-colors ${
              active
                ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
                : "text-light-on-surface hover:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
            }`;
            const paddingLeft = `${8 + row.depth * 14}px`;
            if (row.kind === "folder") {
              return (
                <button
                  key={row.id}
                  type="button"
                  data-mention-index={index}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onPick(row)}
                  style={{ paddingLeft }}
                  className={`${base} font-label text-label-md`}
                  aria-expanded={row.expanded}
                >
                  <Icon
                    name="expand_more"
                    size={14}
                    className={`shrink-0 opacity-70 transition-transform duration-state-change ${row.expanded ? "" : "-rotate-90"}`}
                  />
                  <FolderIcon row={row} />
                  <span className="min-w-0 flex-1 truncate">{row.label}</span>
                  {row.folderType === "skills" && <span className="shrink-0 font-mono text-mono-sm opacity-60">Skill</span>}
                  <span className="shrink-0 font-mono text-mono-sm tabular-nums opacity-60">{row.count}</span>
                </button>
              );
            }
            if (row.kind === "skill") {
              const selected = selectedSkillIds.includes(row.skill.id);
              return (
                <button
                  key={row.id}
                  type="button"
                  data-mention-index={index}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onPick(row)}
                  style={{ paddingLeft }}
                  className={`${base} text-label-sm`}
                >
                  <Icon name="extension" size={14} className="shrink-0 opacity-75" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{row.label}</span>
                    {row.description && <span className="truncate font-body text-label-sm font-normal opacity-70">{row.description}</span>}
                  </span>
                  {selected && <Icon name="check" size={14} className="shrink-0" />}
                </button>
              );
            }
            const selected = selectedKnowledgeIds.includes(row.page.id);
            return (
              <button
                key={row.id}
                type="button"
                data-mention-index={index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onPick(row)}
                style={{ paddingLeft }}
                className={`${base} text-label-sm`}
              >
                <Icon name={row.page.format === "html" ? "html" : "article"} size={14} className="shrink-0 opacity-75" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{row.label}</span>
                  <span className="truncate font-body text-label-sm font-normal opacity-65">{row.description}</span>
                </span>
                {row.page.has_pending && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-light-warning dark:bg-dark-warning" />}
                {selected && <Icon name="check" size={14} className="shrink-0" />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
