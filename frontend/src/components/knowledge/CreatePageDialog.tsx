import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  categoryLabelPath,
  createKnowledgePage,
  fetchCategories,
  flattenCategories,
  type KnowledgeCategory,
} from "../../lib/knowledge";
import { useToast } from "../../context/ToastContext";
import Button from "../ui/button";
import { Field, TextInput, Textarea } from "../ui/form";
import SelectField from "../ui/select";
import KnowledgeDialog from "./KnowledgeDialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: () => void;
};

export default function CreatePageDialog({ open, onOpenChange, onCreated }: Props) {
  const toast = useToast();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [content, setContent] = useState("# 新知识页\n\n开始写正文…");
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setSummary("");
    setCategoryId("");
    setTagsText("");
    setContent("# 新知识页\n\n开始写正文…");
    void fetchCategories().then(setCategories).catch((exc: Error) => toast.push("error", exc.message));
  }, [open, toast]);

  const submit = async () => {
    if (!title.trim()) {
      toast.push("error", "请填写标题");
      return;
    }
    if (!content.trim()) {
      toast.push("error", "Markdown 正文不能为空");
      return;
    }
    setSaving(true);
    try {
      const tags = tagsText.split(/[,，]/).map((t) => t.trim()).filter(Boolean);
      const result = await createKnowledgePage({
        title: title.trim(),
        format: "markdown",
        summary: summary.trim(),
        category_id: categoryId || null,
        tags,
        markdown_content: content,
        change_summary: "手动创建 Markdown 知识页",
      });
      toast.push("success", "已创建草稿，请预览并确认发布");
      onOpenChange(false);
      onCreated?.();
      navigate(`/knowledge/preview/${result.version.id}`);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KnowledgeDialog
      open={open}
      onOpenChange={onOpenChange}
      title="新建 Markdown 知识页"
      desc="创建后先进入预览确认，确认发布后才会出现在线上阅读与 RAG 索引中。"
      wide
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)} disabled={saving}>取消</Button>
          <Button variant="primary" size="sm" onClick={() => void submit()} disabled={saving}>{saving ? "创建中…" : "创建并预览"}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-gutter-md">
        <Field label="标题"><TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={255} placeholder="如：BM25 稀疏检索" /></Field>
        <Field label="一句话摘要"><TextInput value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={500} /></Field>
        <div className="grid gap-gutter-md sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">分类</span>
            <SelectField
              label="分类"
              value={categoryId || "__none__"}
              options={[
                { value: "__none__", label: "未分类（稍后整理）" },
                ...flattenCategories(categories).map((c) => ({
                  value: c.id,
                  label: categoryLabelPath(categories, c.id),
                })),
              ]}
              onChange={(value) => setCategoryId(value === "__none__" ? "" : value)}
            />
          </div>
          <Field label="标签（逗号分隔）"><TextInput value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="如：检索, 数学" /></Field>
        </div>
        <Field label="Markdown 正文"><Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={14} className="font-mono text-mono-sm" /></Field>
      </div>
    </KnowledgeDialog>
  );
}
