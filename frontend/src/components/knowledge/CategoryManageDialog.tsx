import { useEffect, useState } from "react";
import {
  categoryLabelPath,
  createCategory,
  deleteCategory,
  fetchCategories,
  flattenCategories,
  mergeCategory,
  updateCategory,
  type KnowledgeCategory,
} from "../../lib/knowledge";
import { useToast } from "../../context/ToastContext";
import Button from "../ui/button";
import { Field, TextInput } from "../ui/form";
import SelectField from "../ui/select";
import ConfirmDialog from "./ConfirmDialog";
import KnowledgeDialog from "./KnowledgeDialog";

type Props = {
  open: boolean;
  categories: KnowledgeCategory[];
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
};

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

  const flat = flattenCategories(categories);
  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setName("");
      setParentId("");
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

  const parentOptions = [
    { value: "", label: "作为一级分类" },
    ...categories.map((c) => ({ value: c.id, label: c.name })),
  ];

  return (
    <>
      <KnowledgeDialog
        open={open}
        onOpenChange={onOpenChange}
        title="管理分类"
        desc="分类最多两层；分类下有页面或子分类时不能直接删除，可先合并。"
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
                <SelectField label="上级分类" value={parentId || "__root__"} options={[{ value: "__root__", label: "无（一级分类）" }, ...parentOptions.filter((o) => o.value !== "").map((o) => ({ value: o.value, label: o.label }))]} onChange={(value) => setParentId(value === "__root__" ? "" : value)} />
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
                {flat.filter((c) => c.status === "active").map((cat) => {
                  const depth = cat.parent_id ? 1 : 0;
                  const editing = editingId === cat.id;
                  return (
                    <div key={cat.id} className={`flex flex-col gap-2 rounded border border-light-outline-variant p-2 dark:border-dark-outline-variant ${depth ? "ml-4" : ""}`}>
                      <div className="flex flex-wrap items-center gap-2">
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
                            options={flat.filter((c) => c.id !== cat.id && !c.parent_id && c.status === "active").map((c) => ({ value: c.id, label: c.name }))}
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
                    </div>
                  );
                })}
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
