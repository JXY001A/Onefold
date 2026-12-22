import { useEffect, useState } from "react";
import { useToast } from "../../context/ToastContext";
import { categoryLabelPath, createCategory, type KnowledgeCategory } from "../../lib/knowledge";
import Button from "../ui/button";
import { TextInput } from "../ui/form";

type Props = {
  categories: KnowledgeCategory[];
  parentId: string | null;
  onClearParent: () => void;
  onCreated: (cat: KnowledgeCategory) => void;
};

/** 分类下拉底部的自定义分类创建区：支持一级分类或指定一级分类下新建子分类。 */
export default function CategoryCreateForm({ categories, parentId, onClearParent, onCreated }: Props) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const parentPath = parentId ? categoryLabelPath(categories, parentId) : "一级分类";

  useEffect(() => {
    setName("");
  }, [parentId]);

  const submit = async () => {
    const value = name.trim();
    if (!value) {
      toast.push("error", "分类名称不能为空");
      return;
    }
    setCreating(true);
    try {
      const created = await createCategory({ name: value, parent_id: parentId });
      toast.push("success", `已创建分类「${created.name}」`);
      setName("");
      onCreated(created);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mt-1 border-t border-light-outline-variant pt-2 dark:border-dark-outline-variant">
      <div className="mb-1 flex items-center justify-between gap-2 px-1 font-label text-label-xs text-light-outline dark:text-dark-outline">
        <span className="min-w-0 truncate">新建到：{parentPath}</span>
        {parentId && (
          <button
            type="button"
            onClick={onClearParent}
            className="shrink-0 text-light-primary hover:underline dark:text-dark-primary"
          >
            改为一级
          </button>
        )}
      </div>
      <div className="flex items-center gap-1">
        <TextInput
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={parentId ? "输入子分类名称" : "输入新分类名称"}
          maxLength={80}
          aria-label="新建分类名称"
          className="!h-8 min-w-0 flex-1 !rounded-sm !px-2 !text-label-sm"
        />
        <Button variant="primary" size="sm" disabled={creating || !name.trim()} onClick={() => void submit()}>
          {creating ? "创建中…" : "新建"}
        </Button>
      </div>
    </div>
  );
}
