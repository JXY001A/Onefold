import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PageWorkspace from "../components/pages/PageWorkspace";
import Button from "../components/ui/button";
import Icon from "../components/ui/Icon";
import { Card, EmptyText, PageHeader } from "../components/ui/kit";
import { Field, TextInput, Textarea } from "../components/ui/form";
import SelectField from "../components/ui/select";
import { FileDrop } from "../components/ui/file-drop";
import { useToast } from "../context/ToastContext";
import {
  categoryLabelPath,
  commitKnowledgeImport,
  fetchCategories,
  fetchCategorySuggestion,
  fetchCollections,
  uploadKnowledgeImport,
  type KnowledgeCategory,
  type KnowledgeCollection,
  type KnowledgeImportBatch,
  type KnowledgeImportCandidate,
} from "../lib/knowledge";

type ReviewItem = {
  title: string;
  summary: string;
  tagsText: string;
  categoryId: string;
  newCategoryDecision: "pending" | "accept" | "skip";
  newCategoryName: string;
  skip: boolean;
};

type Step = "upload" | "review" | "done";

function initialItem(candidate: KnowledgeImportCandidate): ReviewItem {
  const suggestion = candidate.category_suggestion;
  const hasExisting = suggestion.mode === "existing" && suggestion.category_id;
  return {
    title: candidate.title,
    summary: candidate.summary,
    tagsText: (candidate.tags ?? []).join(", "),
    categoryId: hasExisting ? suggestion.category_id ?? "" : "",
    newCategoryDecision: suggestion.mode === "new" ? "pending" : "skip",
    newCategoryName: suggestion.proposed_name || candidate.suggested_category_name || "",
    skip: false,
  };
}

function itemNeedsDecision(candidate: KnowledgeImportCandidate | undefined, item: ReviewItem): boolean {
  return Boolean(
    candidate?.category_suggestion.mode === "new" &&
      !item.skip &&
      item.newCategoryDecision === "pending" &&
      !item.categoryId,
  );
}

function stepProgress(step: Step, index: number): boolean {
  const active = step === "upload" ? 0 : step === "review" ? 1 : 2;
  return index <= active;
}

export default function KnowledgeImport() {
  const toast = useToast();
  const navigate = useNavigate();
  const detailRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState<Step>("upload");
  const [uploading, setUploading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [batch, setBatch] = useState<KnowledgeImportBatch | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [collections, setCollections] = useState<KnowledgeCollection[]>([]);
  const [collectionId, setCollectionId] = useState("");
  const [newCollectionTitle, setNewCollectionTitle] = useState("");
  const [createdPages, setCreatedPages] = useState<KnowledgeImportBatch["created_pages"]>([]);

  useEffect(() => {
    void Promise.all([fetchCategories(), fetchCollections()])
      .then(([cats, colls]) => {
        setCategories(cats);
        setCollections(colls);
      })
      .catch((exc: Error) => toast.push("error", exc.message));
  }, [toast]);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const result = await uploadKnowledgeImport(file);
      // 导入解析先用启发式兜底，再并行请求模型分类建议；失败时保留兜底建议
      const enriched = await Promise.all(
        result.candidates.map(async (candidate) => {
          try {
            const suggestion = await fetchCategorySuggestion({
              title: candidate.title,
              summary: candidate.summary,
              tags: candidate.tags,
            });
            return { ...candidate, category_suggestion: suggestion };
          } catch {
            return candidate;
          }
        }),
      );
      setBatch({ ...result, candidates: enriched });
      setItems(enriched.map(initialItem));
      setActiveIndex(0);
      setStep("review");
      toast.push("success", `已解析 ${result.detected_pages} 个页面，请确认归类信息`);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const updateItem = (index: number, patch: Partial<ReviewItem>) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const pendingPages = useMemo(
    () => items.filter((item, index) => itemNeedsDecision(batch?.candidates[index], item)).length,
    [items, batch],
  );
  const activeCount = items.filter((item) => !item.skip).length;
  const currentItem = items[activeIndex];
  const currentCandidate = batch?.candidates[activeIndex];

  const selectPage = (index: number) => {
    setActiveIndex(index);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
    }
  };

  const commit = async () => {
    if (!batch) return;
    if (pendingPages > 0) {
      toast.push("error", `还有 ${pendingPages} 篇页面的 AI 新分类建议需要确认或跳过`);
      return;
    }
    if (activeCount === 0) {
      toast.push("error", "至少选择一篇要导入的页面");
      return;
    }
    setCommitting(true);
    try {
      const payloadItems = items.map((item, index) => {
        const acceptNew = item.newCategoryDecision === "accept" && !item.categoryId;
        return {
          index,
          title: item.title.trim(),
          summary: item.summary.trim(),
          tags: item.tagsText.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
          category_id: item.categoryId || null,
          new_category_name: acceptNew ? item.newCategoryName.trim() : null,
          skip: item.skip,
        };
      });
      const result = await commitKnowledgeImport(batch.id, {
        items: payloadItems,
        target_collection_id: collectionId || null,
        new_collection_title: newCollectionTitle.trim() || null,
      });
      setBatch(result.import);
      setCreatedPages(result.import.created_pages);
      setStep("done");
      toast.push("success", `已导入 ${result.pages.length} 篇知识页草稿`);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setCommitting(false);
    }
  };

  const categoryOptions = [
    { value: "__none__", label: "暂不分类（进入未分类）" },
    ...categories.map((cat) => ({ value: cat.id, label: categoryLabelPath(categories, cat.id) })),
  ];

  return (
    <PageWorkspace width="wide">
      <div className="flex flex-col gap-gutter-lg">
        <PageHeader
          title="导入知识页"
          desc="支持 Markdown、单 HTML 文件与 HTML 专题包 zip。AI 只会给出分类建议，新建分类必须由你确认；解析成功的页面导入后直接发布，不再逐页确认。"
          actions={
            <Link to="/knowledge" className="inline-flex items-center gap-1 rounded-sm px-2 py-1 font-label text-label-sm text-light-on-surface-variant hover:bg-light-surface-container-high dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high">
              <Icon name="arrow_back" size={15} />
              返回知识库
            </Link>
          }
        />

        <div className="flex flex-wrap items-center gap-2 font-label text-label-sm">
          {["选择文件", "解析与归类", "导入结果"].map((label, index) => (
            <div key={label} className="flex items-center gap-2">
              <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-mono-sm ${stepProgress(step, index) ? "bg-light-primary text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary" : "bg-light-surface-container-high text-light-outline dark:bg-dark-surface-container-high dark:text-dark-outline"}`}>
                {index + 1}
              </span>
              <span className={index === (step === "upload" ? 0 : step === "review" ? 1 : 2) ? "text-light-on-surface dark:text-dark-on-surface" : "text-light-on-surface-variant dark:text-dark-on-surface-variant"}>{label}</span>
              {index < 2 && <span className="mx-1 text-light-outline dark:text-dark-outline">→</span>}
            </div>
          ))}
        </div>

        {step === "upload" && (
          <Card className="p-gutter-md">
            <FileDrop
              onFile={(file) => void upload(file)}
              disabled={uploading}
              accept=".md,.markdown,.html,.htm,.zip"
              className="flex flex-col items-center justify-center gap-gutter-sm rounded-md border border-dashed border-light-outline-variant px-gutter-lg py-12 text-center hover:border-light-primary dark:border-dark-outline-variant dark:hover:border-dark-primary"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-light-primary-container text-light-primary dark:bg-dark-primary-container dark:text-dark-primary">
                <Icon name={uploading ? "hourglass_top" : "upload_file"} size={22} />
              </span>
              <p className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                {uploading ? "正在解析并生成 AI 分类建议…" : "点击选择或拖拽文件到这里"}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                支持 .md / .markdown / .html / .htm / .zip 专题包；单文件不超过 200 MB
              </p>
            </FileDrop>
          </Card>
        )}

        {step === "review" && batch && currentItem && currentCandidate && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                文件：{batch.filename} · 解析到 {batch.detected_pages} 个页面
                {pendingPages > 0 && <span className="ml-2 text-light-warning-strong dark:text-dark-warning">· {pendingPages} 篇待确认分类</span>}
              </div>
              <Button variant="ghost" size="sm" onClick={() => { setBatch(null); setItems([]); setActiveIndex(0); setStep("upload"); }} disabled={committing}>
                重新选择文件
              </Button>
            </div>

            <div className="grid gap-gutter-md lg:grid-cols-[280px_minmax(0,1fr)]">
              <aside className="min-w-0">
                <Card className="flex max-h-[280px] flex-col overflow-hidden lg:sticky lg:top-gutter-md lg:max-h-[calc(100vh-190px)]">
                  <div className="flex items-center justify-between border-b border-light-outline-variant px-3 py-2 dark:border-dark-outline-variant">
                    <span className="font-headline text-label-md text-light-on-surface dark:text-dark-on-surface">页面导航</span>
                    <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">{activeCount}/{batch.detected_pages} 导入</span>
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1">
                    {batch.candidates.map((candidate, index) => {
                      const item = items[index];
                      if (!item) return null;
                      const active = index === activeIndex;
                      const needs = itemNeedsDecision(candidate, item);
                      const accepted = item.newCategoryDecision === "accept" && !item.categoryId;
                      const category = item.categoryId ? categoryLabelPath(categories, item.categoryId) : "";
                      return (
                        <button
                          key={index}
                          type="button"
                          aria-current={active ? "true" : undefined}
                          onClick={() => selectPage(index)}
                          className={`flex w-full flex-col gap-0.5 rounded-sm px-2 py-2 text-left transition-colors ${
                            active
                              ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
                              : "text-light-on-surface hover:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
                          } ${item.skip ? "opacity-55" : ""}`}
                        >
                          <span className="flex items-center gap-1.5">
                            <span className="shrink-0 font-mono text-mono-sm opacity-70">#{index + 1}</span>
                            <span className="min-w-0 flex-1 truncate font-label text-label-md">{item.title || "未命名页面"}</span>
                            <span className="shrink-0 rounded-sm border border-current/20 px-1 font-mono text-mono-sm opacity-70">
                              {candidate.format === "html" ? "HTML" : "MD"}
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5 pl-6 font-label text-label-xs opacity-80">
                            <span className="truncate">
                              {item.skip
                                ? "已跳过"
                                : needs
                                  ? "待确认新分类"
                                  : accepted
                                    ? `将新建：${item.newCategoryName}`
                                    : category || "暂不分类"}
                            </span>
                            {needs && <span className="shrink-0 text-light-warning-strong dark:text-dark-warning">需确认</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Card>
              </aside>

              <section ref={detailRef} className="flex min-w-0 flex-col gap-gutter-md">
                <Card className={`flex flex-col gap-gutter-md p-gutter-md ${currentItem.skip ? "opacity-70" : ""}`}>
                  <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">#{activeIndex + 1} / {batch.detected_pages}</span>
                        <span className="rounded-sm border border-light-outline-variant px-1.5 py-0.5 font-mono text-mono-sm text-light-on-surface-variant dark:border-dark-outline-variant dark:text-dark-on-surface-variant">
                          {currentCandidate.format === "html" ? "HTML" : "Markdown"}
                        </span>
                        {currentCandidate.html_entry_path && (
                          <span className="truncate font-mono text-mono-sm text-light-outline dark:text-dark-outline">{currentCandidate.html_entry_path}</span>
                        )}
                      </div>
                      {currentCandidate.preview_text && (
                        <p className="mt-1 line-clamp-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {currentCandidate.preview_text}
                        </p>
                      )}
                    </div>
                    <Button variant="ghost" size="xs" aria-pressed={currentItem.skip} onClick={() => updateItem(activeIndex, { skip: !currentItem.skip })}>
                      {currentItem.skip ? "恢复导入此页" : "跳过此页"}
                    </Button>
                  </div>

                  {currentItem.skip ? (
                    <div className="rounded border border-dashed border-light-outline-variant p-6 text-center dark:border-dark-outline-variant">
                      <EmptyText>此页将不会导入。点击右上角「恢复导入此页」可继续编辑。</EmptyText>
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-gutter-md sm:grid-cols-2">
                        <Field label="标题"><TextInput value={currentItem.title} onChange={(e) => updateItem(activeIndex, { title: e.target.value })} maxLength={255} /></Field>
                        <Field label="标签（逗号分隔）"><TextInput value={currentItem.tagsText} onChange={(e) => updateItem(activeIndex, { tagsText: e.target.value })} /></Field>
                      </div>
                      <Field label="摘要"><Textarea value={currentItem.summary} onChange={(e) => updateItem(activeIndex, { summary: e.target.value })} rows={2} maxLength={500} /></Field>

                      <div className="flex flex-col gap-2 rounded border border-light-outline-variant bg-light-surface-container-low p-3 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
                        <div className="flex flex-wrap items-center gap-2">
                          <Icon name="auto_awesome" size={15} className="text-light-primary dark:text-dark-primary" />
                          <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">AI 分类建议</span>
                          <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">置信度 {Math.round((currentCandidate.category_suggestion.confidence ?? 0) * 100)}%</span>
                        </div>
                        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {currentCandidate.category_suggestion.mode === "existing"
                            ? `建议归入现有分类「${currentCandidate.category_suggestion.category_path}」：${currentCandidate.category_suggestion.reason}`
                            : `现有分类匹配不足，建议新建分类「${currentItem.newCategoryName}」：${currentCandidate.category_suggestion.reason}`}
                        </p>
                        {currentCandidate.category_suggestion.mode === "new" && !currentItem.categoryId && (
                          currentItem.newCategoryDecision === "pending" ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <Button variant="primary" size="xs" onClick={() => updateItem(activeIndex, { newCategoryDecision: "accept" })}>
                                确认新建分类「{currentItem.newCategoryName}」
                              </Button>
                              <Button variant="secondary" size="xs" onClick={() => updateItem(activeIndex, { newCategoryDecision: "skip", categoryId: "" })}>
                                暂不分类
                              </Button>
                              <span className="font-label text-label-sm text-light-warning-strong dark:text-dark-warning">需要你明确选择后才能导入</span>
                            </div>
                          ) : currentItem.newCategoryDecision === "accept" ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-sm bg-light-primary-container px-2 py-0.5 font-label text-label-sm text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">
                                将新建分类：{currentItem.newCategoryName}
                              </span>
                              <Button variant="ghost" size="xs" onClick={() => updateItem(activeIndex, { newCategoryDecision: "pending" })}>重新选择</Button>
                            </div>
                          ) : (
                            <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">已选择不新建分类，可归入现有分类或暂不分类。</span>
                          )
                        )}
                        <div className="flex flex-col gap-1">
                          <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">最终分类</span>
                          <SelectField
                            label="最终分类"
                            value={currentItem.categoryId || "__none__"}
                            options={categoryOptions}
                            onChange={(value) => updateItem(activeIndex, { categoryId: value === "__none__" ? "" : value, newCategoryDecision: value === "__none__" ? "skip" : currentItem.newCategoryDecision })}
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between gap-2 border-t border-light-outline-variant pt-3 dark:border-dark-outline-variant">
                    <Button variant="secondary" size="xs" disabled={activeIndex === 0} onClick={() => selectPage(activeIndex - 1)}>
                      上一页
                    </Button>
                    <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">{activeIndex + 1} / {batch.detected_pages}</span>
                    <Button variant="secondary" size="xs" disabled={activeIndex >= batch.detected_pages - 1} onClick={() => selectPage(activeIndex + 1)}>
                      下一页
                    </Button>
                  </div>
                </Card>

                <Card className="flex flex-col gap-gutter-md p-gutter-md">
                  <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">专题集（可选）</h2>
                  <div className="grid gap-gutter-md sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">加入已有专题集</span>
                      <SelectField
                        label="专题集"
                        value={collectionId || "__none__"}
                        options={[{ value: "__none__", label: "不加入专题集" }, ...collections.map((c) => ({ value: c.id, label: c.title }))]}
                        onChange={(value) => setCollectionId(value === "__none__" ? "" : value)}
                      />
                    </div>
                    <Field label="或新建专题集">
                      <TextInput value={newCollectionTitle} onChange={(e) => setNewCollectionTitle(e.target.value)} placeholder={collectionId ? "已选择已有专题集时不生效" : "如：数学必会必懂"} disabled={Boolean(collectionId)} maxLength={128} />
                    </Field>
                  </div>
                </Card>

                <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                  <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                    {pendingPages > 0 ? `还有 ${pendingPages} 篇页面的新分类建议需要确认或跳过。` : `将导入 ${activeCount} 篇页面；解析成功的页面会直接发布，RAG 索引将在后台同步（发布失败则保留待确认）。`}
                  </p>
                  <Button variant="primary" size="sm" disabled={committing || pendingPages > 0 || activeCount === 0} onClick={() => void commit()}>
                    {committing ? "导入中…" : "确认导入"}
                  </Button>
                </div>
              </section>
            </div>
          </>
        )}

        {step === "done" && (
          <Card className="flex flex-col gap-gutter-md p-gutter-lg">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">导入完成</h2>
              <EmptyText>解析成功的页面已直接发布，RAG 索引正在后台同步；仅发布失败的页面保留为待确认草稿。</EmptyText>
            </div>
            <div className="flex flex-col gap-2">
              {createdPages.map((item) => (
                <div key={item.page_id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-light-outline-variant p-3 dark:border-dark-outline-variant">
                  <div className="min-w-0">
                    <p className="truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">{item.title}</p>
                    <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                      {item.format === "html" ? "HTML" : "Markdown"} ·{" "}
                      {item.published ? "已发布" : item.publish_error ? `发布失败：${item.publish_error}` : "待确认"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!item.published && item.version_id && (
                      <Button variant="primary" size="xs" onClick={() => navigate(`/knowledge/preview/${item.version_id}`)}>预览并确认</Button>
                    )}
                    <Button variant="secondary" size="xs" onClick={() => navigate(`/knowledge?page=${item.page_id}`)}>打开预览</Button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/knowledge" className="inline-flex items-center rounded-sm border border-light-outline-variant px-3 py-1.5 font-label text-label-sm text-light-on-surface hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high">
                返回知识库
              </Link>
              <Button variant="secondary" size="sm" onClick={() => { setBatch(null); setItems([]); setCreatedPages([]); setActiveIndex(0); setStep("upload"); setCollectionId(""); setNewCollectionTitle(""); }}>
                继续导入
              </Button>
            </div>
          </Card>
        )}
      </div>
    </PageWorkspace>
  );
}
