import { useEffect, useState } from "react";
import {
  addPageToCollection,
  categoryLabelPath,
  fetchCategories,
  fetchCollections,
  removePageFromCollection,
  updateKnowledgePage,
  type KnowledgeCategory,
  type KnowledgeCollection,
  type KnowledgePageDetail,
} from "../../lib/knowledge";
import { useToast } from "../../context/ToastContext";
import Button from "../ui/button";
import { Field, TextInput, Textarea } from "../ui/form";
import SelectField from "../ui/select";
import KnowledgeDialog from "./KnowledgeDialog";

type Props = {
  open: boolean;
  page: KnowledgePageDetail;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

export default function MetaEditDialog({ open, page, onOpenChange, onSaved }: Props) {
  const toast = useToast();
  const [title, setTitle] = useState(page.title);
  const [summary, setSummary] = useState(page.summary);
  const [categoryId, setCategoryId] = useState(page.category_id ?? "");
  const [visibility, setVisibility] = useState(page.visibility);
  const [tagsText, setTagsText] = useState(page.tags.join(", "));
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [collections, setCollections] = useState<KnowledgeCollection[]>([]);
  const [selectedCollections, setSelectedCollections] = useState<string[]>(page.collections.map((c) => c.id));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(page.title);
    setSummary(page.summary);
    setCategoryId(page.category_id ?? "");
    setVisibility(page.visibility);
    setTagsText(page.tags.join(", "));
    setSelectedCollections(page.collections.map((c) => c.id));
    void Promise.all([fetchCategories(), fetchCollections()])
      .then(([cats, colls]) => {
        setCategories(cats);
        setCollections(colls);
      })
      .catch((exc: Error) => toast.push("error", exc.message));
  }, [open, page, toast]);

  const toggleCollection = (id: string) => {
    setSelectedCollections((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const save = async () => {
    if (!title.trim()) {
      toast.push("error", "知识页标题不能为空");
      return;
    }
    setSaving(true);
    try {
      const tags = tagsText.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
      await updateKnowledgePage(page.id, {
        title: title.trim(),
        summary: summary.trim(),
        category_id: categoryId || null,
        visibility,
        tags,
      });
      const before = new Set(page.collections.map((c) => c.id));
      const after = new Set(selectedCollections);
      await Promise.all([
        ...selectedCollections.filter((id) => !before.has(id)).map((id) => addPageToCollection(id, page.id)),
        ...page.collections.filter((c) => !after.has(c.id)).map((c) => removePageFromCollection(c.id, page.id)),
      ]);
      toast.push("success", "已保存页面信息");
      onOpenChange(false);
      onSaved();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const categoryOptions = [
    { value: "", label: "未分类" },
    ...categories.map((cat) => ({ value: cat.id, label: categoryLabelPath(categories, cat.id) })),
  ];
  const visibilityOptions = [
    { value: "private", label: "仅自己可见" },
    { value: "public", label: "公开到公共知识库" },
  ];

  return (
    <KnowledgeDialog
      open={open}
      onOpenChange={onOpenChange}
      title="编辑页面信息"
      desc="修改标题、摘要、分类、标签与可见范围；不会改变正文版本。"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>取消</Button>
          <Button variant="primary" size="sm" onClick={() => void save()} disabled={saving}>{saving ? "保存中…" : "保存"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-gutter-md">
        <Field label="标题"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} /></Field>
        <Field label="一句话摘要"><Textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} maxLength={500} /></Field>
        <div className="grid gap-gutter-md sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">分类</span>
            <SelectField label="分类" value={categoryId} options={categoryOptions} onChange={setCategoryId} />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">可见范围</span>
            <SelectField label="可见范围" value={visibility} options={visibilityOptions} onChange={(value) => setVisibility(value as "private" | "public")} />
          </div>
        </div>
        <Field label="标签（逗号分隔）"><TextInput value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="如：检索, 数学" /></Field>
        {collections.length > 0 && (
          <div>
            <p className="mb-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">专题集</p>
            <div className="flex flex-wrap gap-1.5">
              {collections.map((coll) => {
                const active = selectedCollections.includes(coll.id);
                return (
                  <Button
                    key={coll.id}
                    variant={active ? "primary" : "secondary"}
                    size="xs"
                    aria-pressed={active}
                    onClick={() => toggleCollection(coll.id)}
                  >
                    {coll.title}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </KnowledgeDialog>
  );
}
