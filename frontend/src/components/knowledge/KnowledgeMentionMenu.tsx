import { useEffect, useRef } from "react";
import type { MentionRow } from "../../lib/mentionTree";
import Icon from "../ui/Icon";

type Props = {
  rows: MentionRow[];
  selectedSkillIds: string[];
  selectedKnowledgeIds: string[];
  query: string;
  onPick: (row: MentionRow) => void;
  /** 点击弹窗外部时关闭弹窗（保留输入框中的 @ 文本） */
  onDismiss: () => void;
};

/** 输入框引用浮层：Skill 扁平分组 + 知识页分类树；点击外部关闭，仅鼠标/触控展开与选择。 */
export default function KnowledgeMentionMenu({ rows, selectedSkillIds, selectedKnowledgeIds, query, onPick, onDismiss }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dismissRef = useRef(onDismiss);

  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  // 监听弹窗外部点击与 Esc：在捕获阶段处理，避免被其他按钮点击打断
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        dismissRef.current();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismissRef.current();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, []);

  let heading: "skills" | "pages" | null = null;

  return (
    <div
      ref={rootRef}
      className="absolute bottom-full left-1.5 z-40 mb-2 w-[348px] max-w-[calc(100%-12px)] overflow-hidden rounded-mention border border-light-composer-border bg-light-surface shadow-mention dark:border-dark-composer-border dark:bg-dark-surface-container dark:shadow-mention-dark"
    >
      <div className="flex items-center gap-2 border-b border-light-composer-separator px-3 py-2.5 dark:border-dark-composer-separator">
        <Icon name="search" size={14} className="shrink-0 text-light-outline dark:text-dark-outline" />
        <span className="min-w-0 truncate font-label text-label-md text-light-composer-text dark:text-dark-composer-text">
          {query || "选择引用"}
        </span>
        <span className="shrink-0 font-label text-label-sm text-light-composer-placeholder dark:text-dark-composer-placeholder">
          · 匹配 {rows.length} 项结果
        </span>
      </div>

      <div className="max-h-[340px] overflow-y-auto p-1.5">
        {rows.length === 0 ? (
          <p className="px-2 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {query ? `没有匹配“${query}”的 Skill 或知识页` : "没有可引用的 Skill 或知识页"}
          </p>
        ) : (
          rows.map((row) => {
            const section = row.kind === "skill" ? "skills" : "pages";
            const newSection = section !== heading;
            heading = section;
            const groupTitle = section === "skills" ? "Skill" : "知识页";

            if (row.kind === "folder") {
              return (
                <div key={row.id}>
                  {newSection && (
                    <div className="mt-1.5 border-t border-light-composer-separator px-2 pb-1 pt-2 font-label text-[11px] font-semibold text-light-outline first:mt-0 first:border-t-0 first:pt-1 dark:border-dark-composer-separator dark:text-dark-outline">
                      {groupTitle}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onPick(row)}
                    style={{ paddingLeft: `${8 + row.depth * 14}px` }}
                    className="flex w-full items-center gap-1.5 rounded-[7px] py-[7px] pr-2.5 text-left font-label text-label-md text-light-composer-text transition-colors hover:bg-light-composer-hover dark:text-dark-composer-text dark:hover:bg-dark-composer-hover"
                    aria-expanded={row.expanded}
                  >
                    <Icon
                      name="expand_more"
                      size={14}
                      className={`shrink-0 text-light-outline transition-transform duration-state-change dark:text-dark-outline ${row.expanded ? "" : "-rotate-90"}`}
                    />
                    <Icon
                      name={row.folderType === "knowledge" || row.folderType === "public_knowledge" ? "menu_book" : "folder"}
                      size={15}
                      className="shrink-0 opacity-75"
                    />
                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-light-composer-placeholder dark:text-dark-composer-placeholder">
                      {row.count}
                    </span>
                  </button>
                </div>
              );
            }

            if (row.kind === "skill") {
              const selected = selectedSkillIds.includes(row.skill.id);
              return (
                <div key={row.id}>
                  {newSection && (
                    <div className="px-2 pb-1 pt-1 font-label text-[11px] font-semibold text-light-outline dark:text-dark-outline">
                      {groupTitle}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onPick(row)}
                    style={{ paddingLeft: `${8 + row.depth * 14}px` }}
                    className="flex w-full items-center justify-between gap-2.5 rounded-[7px] py-[7px] pr-2.5 text-left font-label text-label-md text-light-composer-text transition-colors hover:bg-light-composer-hover dark:text-dark-composer-text dark:hover:bg-dark-composer-hover"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Icon name="extension" size={14} className="shrink-0 opacity-75" />
                      <span className="truncate">{row.label}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {selected && <Icon name="check" size={13} className="shrink-0" />}
                      <span className="max-w-[110px] truncate font-label text-[11.5px] text-light-composer-placeholder dark:text-dark-composer-placeholder">
                        {row.description}
                      </span>
                    </span>
                  </button>
                </div>
              );
            }

            const selected = selectedKnowledgeIds.includes(row.page.id);
            return (
              <div key={row.id}>
                {newSection && (
                  <div className="mt-1.5 border-t border-light-composer-separator px-2 pb-1 pt-2 font-label text-[11px] font-semibold text-light-outline dark:border-dark-composer-separator dark:text-dark-outline">
                    {groupTitle}
                  </div>
                )}
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onPick(row)}
                  style={{ paddingLeft: `${8 + row.depth * 14}px` }}
                  className="flex w-full items-center justify-between gap-2.5 rounded-[7px] py-[7px] pr-2.5 text-left font-label text-label-md text-light-composer-text transition-colors hover:bg-light-composer-hover dark:text-dark-composer-text dark:hover:bg-dark-composer-hover"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-2">
                    <Icon
                      name={row.page.format === "html" ? "html" : "menu_book"}
                      size={14}
                      className="shrink-0 opacity-75"
                    />
                    <span className="truncate">{row.label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {row.page.has_pending && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-light-warning dark:bg-dark-warning" />
                    )}
                    {selected && <Icon name="check" size={13} className="shrink-0" />}
                    <span className="max-w-[90px] truncate font-label text-[11.5px] text-light-composer-placeholder dark:text-dark-composer-placeholder">
                      {row.description}
                    </span>
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
