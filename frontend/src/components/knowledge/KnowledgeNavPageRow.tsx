import { useRef, useState, type DragEvent } from "react";
import type { KnowledgePageSummary } from "../../lib/knowledge";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { TextInput } from "../ui/form";
import { IndexStatusBadge } from "./KnowledgeBits";

type Props = {
  page: KnowledgePageSummary;
  active: boolean;
  selectMode: boolean;
  checked: boolean;
  onSelectPage: (page: KnowledgePageSummary) => void;
  onToggleCheck?: (pageId: string) => void;
  onDeletePage?: (page: KnowledgePageSummary) => void;
  onRenamePage?: (pageId: string, title: string) => Promise<boolean>;
  draggable?: boolean;
  onDragStart?: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
};

/** 目录树中的知识页行：支持勾选、选中、双击/按钮重命名、拖拽归类、删除与索引状态。 */
export default function KnowledgeNavPageRow({
  page,
  active,
  selectMode,
  checked,
  onSelectPage,
  onToggleCheck,
  onDeletePage,
  onRenamePage,
  draggable = false,
  onDragStart,
  onDragEnd,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(page.title);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const cancelBlurRef = useRef(false);
  const canDelete = !selectMode && Boolean(onDeletePage) && !page.readonly;
  const canRename = !selectMode && Boolean(onRenamePage) && !page.readonly;
  const actionCount = Number(canRename) + Number(canDelete);
  const pageIcon = page.format === "html" ? "description" : "code";

  const startRename = () => {
    if (!canRename || savingRef.current) return;
    cancelBlurRef.current = false;
    setDraft(page.title);
    setEditing(true);
  };

  const cancelRename = () => {
    cancelBlurRef.current = true;
    setEditing(false);
    setDraft(page.title);
  };

  const saveRename = async () => {
    if (savingRef.current || !onRenamePage) return;
    const next = draft.trim();
    if (next === page.title) {
      setEditing(false);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const ok = await onRenamePage(page.id, next);
      if (ok) setEditing(false);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <div className="flex items-center gap-2 rounded-sm px-2 py-1">
        <Icon name={pageIcon} size={15} className="shrink-0 text-light-outline dark:text-dark-outline" />
        <TextInput
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={255}
          disabled={saving}
          aria-label={`重命名 ${page.title}`}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void saveRename();
            } else if (event.key === "Escape") {
              event.preventDefault();
              cancelRename();
            }
          }}
          onBlur={() => {
            if (cancelBlurRef.current) {
              cancelBlurRef.current = false;
              return;
            }
            void saveRename();
          }}
          className="!h-6 min-w-0 flex-1 !rounded-sm !px-1.5 !py-0 !text-label-md"
        />
        <IndexStatusBadge status={page.index_status} error={page.index_error} variant="layers" />
      </div>
    );
  }

  const marked = selectMode && checked;
  const rowTone = marked
    ? "bg-light-primary-container/70 text-light-on-primary-container dark:bg-dark-primary-container/70 dark:text-dark-on-primary-container"
    : active
      ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
      : `text-light-on-surface hover:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high ${
          actionCount > 0 ? "lg:group-focus-within:bg-light-surface-container-high dark:lg:group-focus-within:bg-dark-surface-container-high" : ""
        }`;

  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`group relative flex items-center justify-between gap-2 rounded-sm px-2 py-1 transition-colors duration-state-change ${
        actionCount > 0 ? "max-lg:pr-14" : ""
      } ${draggable ? "cursor-grab active:cursor-grabbing" : ""} ${rowTone}`}
    >
      <button
        type="button"
        onClick={() => (selectMode ? onToggleCheck?.(page.id) : onSelectPage(page))}
        onDoubleClick={(event) => {
          if (!canRename) return;
          event.preventDefault();
          startRename();
        }}
        aria-current={!selectMode && active ? "page" : undefined}
        aria-pressed={selectMode ? checked : undefined}
        title={canRename ? `${page.title}（双击重命名）` : page.title}
        className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
      >
        {selectMode && (
          <Icon
            name={checked ? "check_box" : "check_box_outline_blank"}
            size={16}
            filled={checked}
            className="shrink-0 opacity-80"
          />
        )}
        <Icon
          name={pageIcon}
          size={15}
          className={`shrink-0 ${
            marked || active
              ? "text-light-primary dark:text-dark-primary"
              : "text-light-outline group-hover:text-light-on-surface-variant dark:text-dark-outline dark:group-hover:text-dark-on-surface-variant"
          }`}
        />
        <span className="min-w-0 truncate font-label text-label-md">{page.title}</span>
        {page.has_pending && (
          <span
            role="img"
            aria-label="有待确认草稿"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-light-warning dark:bg-dark-warning"
          />
        )}
      </button>

      <IndexStatusBadge status={page.index_status} error={page.index_error} variant="layers" />

      {actionCount > 0 && (
        <div
          className={`absolute inset-y-0 right-1 flex items-center gap-1 pl-2 opacity-100 transition-opacity duration-state-change lg:pointer-events-none lg:opacity-0 lg:group-hover:pointer-events-auto lg:group-hover:opacity-100 lg:group-focus-within:pointer-events-auto lg:group-focus-within:opacity-100 ${
            marked || active
              ? "lg:bg-light-primary-container dark:lg:bg-dark-primary-container"
              : "lg:bg-light-surface-container-high dark:lg:bg-dark-surface-container-high"
          }`}
        >
          {canRename && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`重命名 ${page.title}`}
              title="重命名"
              onClick={(event) => {
                event.stopPropagation();
                startRename();
              }}
              className="!h-5 !w-5 !rounded-sm !p-0 text-current opacity-80 hover:bg-light-surface-container hover:opacity-100 dark:hover:bg-dark-surface-container"
            >
              <Icon name="edit" size={14} />
            </Button>
          )}
          {canDelete && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`删除 ${page.title}`}
              title="删除"
              onClick={(event) => {
                event.stopPropagation();
                onDeletePage?.(page);
              }}
              className="!h-5 !w-5 !rounded-sm !p-0 text-current opacity-80 hover:bg-light-surface-container hover:text-light-error-strong hover:opacity-100 dark:hover:bg-dark-surface-container dark:hover:text-dark-error"
            >
              <Icon name="delete" size={14} />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
