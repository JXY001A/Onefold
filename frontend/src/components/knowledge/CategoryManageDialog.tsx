import { useEffect, useMemo, useState, type DragEvent } from "react";
import {
  categoryLabelPath,
  createCategory,
  deleteCategory,
  flattenCategories,
  mergeCategory,
  reorderKnowledgeCategories,
  updateCategory,
  type KnowledgeCategory,
} from "../../lib/knowledge";
import { useToast } from "../../context/ToastContext";
import Button from "../ui/button";
import { Field, TextInput } from "../ui/form";
import Icon from "../ui/Icon";
import SelectField from "../ui/select";
import ConfirmDialog from "./ConfirmDialog";
import KnowledgeDialog from "./KnowledgeDialog";

type Props = {
  open: boolean;
  categories: KnowledgeCategory[];
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
};

type DropPosition = "before" | "after";

/** 管理分类弹窗：支持层级折叠、同级拖拽排序、新建、重命名、合并与删除。 */
export default function CategoryManageDialog({ open, categories, onOpenChange, onChanged }: Props) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [mergeSource, setMergeSource] = useState<KnowledgeCategory | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string; position: DropPosition } | null>(null);

  const flat = useMemo(() => flattenCategories(categories), [categories]);
  const byId = useMemo(() => new Map(flat.map((item) => [item.id, item])), [flat]);
  const activeRoots = useMemo(
    () => categories.filter((item) => item.status === "active" && !item.parent_id),
    [categories],
  );
  const childrenOf = (cat: KnowledgeCategory) => (cat.children ?? []).filter((c) => c.status === "active");

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setName("");
      setParentId("");
      setDraggingId(null);
      setDropHint(null);
    }
  }, [open]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.push("success", done);
      onChanged();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const parentOptions = [
    { value: "__root__", label: "无（一级分类）" },
    ...activeRoots.map((c) => ({ value: c.id, label: c.name })),
  ];

  const handleDragStart = (event: DragEvent<HTMLDivElement>, id: string) => {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-onefold-category", id);
    setDraggingId(id);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>, target: KnowledgeCategory) => {
    const source = draggingId ? byId.get(draggingId) : null;
    if (!source || source.id === target.id || source.parent_id !== target.parent_id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const position: DropPosition = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    setDropHint((prev) =>
      prev?.id === target.id && prev.position === position ? prev : { id: target.id, position },
    );
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>, target: KnowledgeCategory) => {
    event.preventDefault();
    const sourceId = draggingId || event.dataTransfer.getData("application/x-onefold-category");
    const hint = dropHint?.id === target.id ? dropHint.position : "before";
    setDraggingId(null);
    setDropHint(null);
    const source = sourceId ? byId.get(sourceId) : null;
    if (!source || source.id === target.id || source.parent_id !== target.parent_id) return;
    const siblings = target.parent_id
      ? childrenOf(byId.get(target.parent_id) ?? ({ ...target, children: [] } as KnowledgeCategory))
      : activeRoots;
    const ids = siblings.map((item) => item.id).filter((id) => id !== source.id);
    const targetIndex = ids.indexOf(target.id);
    if (targetIndex < 0) return;
    ids.splice(targetIndex + (hint === "after" ? 1 : 0), 0, source.id);
    void run(() => reorderKnowledgeCategories(source.parent_id, ids), "已保存分类排序");
  };

  const renderCategory = (cat: KnowledgeCategory, depth: number) => {
    const children = childrenOf(cat);
    const expanded = !collapsed.has(cat.id);
    const editing = editingId === cat.id;
    const dropping = dropHint?.id === cat.id ? dropHint.position : null;
    return (
      <div
        key={cat.id}
        draggable={!busy && !editing}
        onDragStart={(event) => handleDragStart(event, cat.id)}
        onDragEnd={() => {
          setDraggingId(null);
          setDropHint(null);
        }}
        onDragOver={(event) => {
          event.stopPropagation();
          handleDragOver(event, cat);
        }}
        onDragLeave={() => {
          if (dropHint?.id === cat.id) setDropHint(null);
        }}
        onDrop={(event) => {
          event.stopPropagation();
          handleDrop(event, cat);
        }}
        className={`relative flex flex-col gap-2 rounded border border-light-outline-variant p-2 transition-colors dark:border-dark-outline-variant ${
          depth ? "ml-4" : ""
        } ${draggingId === cat.id ? "opacity-50" : ""} ${
          dropping ? "border-light-primary dark:border-dark-primary" : ""
        }`}
      >
        {dropping === "before" && (
          <span aria-hidden="true" className="absolute -top-1 left-0 right-0 h-0.5 rounded bg-light-primary dark:bg-dark-primary" />
        )}
        {dropping === "after" && (
          <span aria-hidden="true" className="absolute -bottom-1 left-0 right-0 h-0.5 rounded bg-light-primary dark:bg-dark-primary" />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span
            title="拖动排序"
            aria-hidden="true"
            className="flex h-6 w-5 shrink-0 cursor-grab items-center justify-center text-light-outline active:cursor-grabbing dark:text-dark-outline"
          >
            <Icon name="drag_indicator" size={15} />
          </span>
          {children.length > 0 ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label={expanded ? `收起 ${cat.name}` : `展开 ${cat.name}`}
              title={expanded ? "收起子分类" : "展开子分类"}
              onClick={() => toggleCollapse(cat.id)}
              className="!h-6 !w-6"
            >
              <span className={`flex items-center transition-transform duration-state-change ${expanded ? "" : "-rotate-90"}`}>
                <Icon name="expand_more" size={16} />
              </span>
            </Button>
          ) : (
            <span className="h-6 w-6 shrink-0" />
          )}
          {editing ? (
            <>
              <TextInput value={editingName} onChange={(e) => setEditingName(e.target.value)} className="!h-8 max-w-[220px]" aria-label="分类名称" />
              <Button
                size="xs"
                disabled={busy || !editingName.trim()}
                onClick={() => {
                  void run(async () => {
                    await updateCategory(cat.id, { name: editingName.trim() });
                    setEditingId(null);
                  }, "已重命名分类");
                }}
              >
                保存
              </Button>
              <Button variant="ghost" size="xs" onClick={() => setEditingId(null)}>取消</Button>
            </>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                {categoryLabelPath(categories, cat.id)}
              </span>
              <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">{cat.page_count} 页</span>
              <Button variant="ghost" size="xs" onClick={() => { setEditingId(cat.id); setEditingName(cat.name); }}>重命名</Button>
              <Button variant="ghost" size="xs" onClick={() => { setMergeSource(cat); setMergeTargetId(""); }}>合并</Button>
              <Button variant="ghost" size="xs" className="text-light-error-strong dark:text-dark-error" onClick={() => setDeleteTarget(cat)}>删除</Button>
            </>
          )}
        </div>
        {mergeSource?.id === cat.id && (
          <div className="flex flex-wrap items-center gap-2 rounded bg-light-surface-container-low p-2 dark:bg-dark-surface-container-low">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">合并到：</span>
            <SelectField
              label="合并目标分类"
              value={mergeTargetId}
              options={activeRoots.filter((c) => c.id !== cat.id).map((c) => ({ value: c.id, label: c.name }))}
              onChange={setMergeTargetId}
            />
            <Button
              size="sm"
              variant="danger"
              disabled={busy || !mergeTargetId}
              onClick={() => {
                const source = mergeSource;
                const target = mergeTargetId;
                setMergeSource(null);
                void run(async () => {
                  await mergeCategory(source.id, target);
                }, "已合并分类并迁移页面");
              }}
            >
              确认合并
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setMergeSource(null)}>取消</Button>
          </div>
        )}
        {children.length > 0 && expanded && (
          <div className="flex flex-col gap-2">
            {children.map((child) => renderCategory(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <KnowledgeDialog
        open={open}
        onOpenChange={onOpenChange}
        title="管理分类"
        desc="分类最多两层；支持拖拽同级分类排序；分类下有页面或子分类时不能直接删除，可先合并。"
        wide
      >
        <div className="flex flex-col gap-gutter-lg">
          <section className="flex flex-col gap-gutter-sm">
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">新建分类</h3>
            <div className="flex flex-col gap-gutter-sm sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <Field label="分类名称">
                  <TextInput value={name} onChange={(e) => setName(e.target.value)} placeholder="如：数学 / 线性代数" maxLength={80} />
                </Field>
              </div>
              <div className="flex flex-col gap-1 sm:w-[200px]">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">上级分类</span>
                <SelectField label="上级分类" value={parentId || "__root__"} options={parentOptions} onChange={(value) => setParentId(value === "__root__" ? "" : value)} />
              </div>
              <Button
                variant="primary"
                size="sm"
                disabled={busy || !name.trim()}
                onClick={() => {
                  void run(async () => {
                    await createCategory({ name: name.trim(), parent_id: parentId || null });
                    setName("");
                    setParentId("");
                  }, "已新建分类");
                }}
              >
                新建
              </Button>
            </div>
          </section>

          <section className="flex flex-col gap-gutter-sm">
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">现有分类</h3>
            {flat.length === 0 ? (
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">还没有分类；可以先在导入或编辑页面时创建。</p>
            ) : (
              <div className="flex flex-col gap-2">
                {activeRoots.map((cat) => renderCategory(cat, 0))}
              </div>
            )}
          </section>
        </div>
      </KnowledgeDialog>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除分类"
        desc={deleteTarget ? `确定删除分类「${deleteTarget.name}」吗？分类下仍有页面或子分类时将无法删除。` : ""}
        confirmText="删除"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) void run(() => deleteCategory(target.id), "已删除分类");
        }}
      />
    </>
  );
}
