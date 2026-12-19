import { useCallback, useEffect, useRef, useState, type DragEvent as ReactDragEvent } from "react";
import PageWorkspace from "../components/pages/PageWorkspace";
import ListSkeleton from "../components/ui/list-skeleton";
import SkillDeleteDialog from "../components/skills/SkillDeleteDialog";
import SkillGitHubImportDialog from "../components/skills/SkillGitHubImportDialog";
import SkillImportConstraints from "../components/skills/SkillImportConstraints";
import SkillInspector from "../components/skills/SkillInspector";
import SkillList from "../components/skills/SkillList";
import Button from "../components/ui/button";
import Chip from "../components/ui/chip";
import Icon from "../components/ui/Icon";
import SelectField from "../components/ui/select";
import { TextInput } from "../components/ui/form";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  SKILL_IMPORT_ACCEPT,
  deleteSkill,
  fetchSkills,
  importSkill,
  isSkillImportFile,
  publishSkill,
  setSkillEnabled,
  type Skill,
  type SkillVisibility,
} from "../lib/skills";

/** Skill 目录：个人/公共两层、管理员发布公共、导入与启停。 */
export default function Skills() {
  const toast = useToast();
  const { me } = useAuth();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<SkillVisibility>("personal");
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importVisibility, setImportVisibility] = useState<SkillVisibility>("personal");
  const [deleting, setDeleting] = useState<Skill | null>(null);
  const [githubOpen, setGithubOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepthRef = useRef(0);

  const guest = me?.kind === "guest";
  const canPublic = Boolean(me?.capabilities?.includes("skill_public_manage"));
  const load = useCallback(async () => {
    try {
      setSkills(await fetchSkills());
      setError(null);
    } catch (exc) {
      setError((exc as Error).message);
      toast.push("error", (exc as Error).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => { if (guest) setTab("public"); }, [guest]);
  const visible = skills.filter((skill) => skill.visibility === tab);
  const keyword = filter.trim().toLowerCase();
  const filtered = keyword
    ? visible.filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(keyword))
    : visible;
  const enabledCount = visible.filter((skill) => skill.enabled).length;
  const personalCount = skills.filter((skill) => skill.visibility === "personal").length;
  const activeId = filtered.some((skill) => skill.id === selectedId) ? selectedId : filtered[0]?.id ?? null;
  const selected = filtered.find((skill) => skill.id === activeId) ?? null;
  const toggle = async (skill: Skill) => {
    if (busyId) return;
    setBusyId(skill.id);
    try {
      await setSkillEnabled(skill.id, !skill.enabled);
      toast.push("success", skill.enabled ? `已停用「${skill.name}」` : `已启用「${skill.name}」`);
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusyId(null);
    }
  };
  const chooseFile = () => {
    if (!canPublic) setImportVisibility("personal");
    fileRef.current?.click();
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    if (!isSkillImportFile(file.name)) {
      toast.push("error", "只支持 .md 或 .zip 文件");
      return;
    }
    setImporting(true);
    try {
      const skill = await importSkill(file, guest ? "personal" : importVisibility);
      toast.push("success", `已导入「${skill.name}」`);
      setTab(skill.visibility);
      setSelectedId(skill.id);
      setFilter("");
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const publish = async (skill: Skill) => {
    if (busyId) return;
    setBusyId(skill.id);
    try {
      const updated = await publishSkill(skill.id);
      toast.push("success", `已将「${updated.name}」上架为公共 Skill`);
      setTab("public");
      setSelectedId(updated.id);
      setFilter("");
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusyId(null);
    }
  };
  const hasFileDrag = (event: ReactDragEvent<HTMLElement>) =>
    Array.from(event.dataTransfer.types ?? []).includes("Files");
  const canDrop = !guest && !importing;
  const onDragEnter = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!canDrop || !hasFileDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragging(true);
  };
  const onDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = canDrop ? "copy" : "none";
  };
  const onDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!canDrop || !hasFileDrag(event)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  };
  const onDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!hasFileDrag(event)) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    if (guest) {
      toast.push("error", "登录后才能导入 Skill");
      return;
    }
    if (importing) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) return;
    if (files.length > 1) {
      toast.push("error", "一次只能导入一个 Skill 文件");
      return;
    }
    void onFile(files[0]);
  };
  const remove = async () => {
    if (!deleting) return;
    setBusyId(deleting.id);
    try {
      await deleteSkill(deleting.id);
      toast.push("success", `已删除「${deleting.name}」`);
      setDeleting(null);
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusyId(null);
    }
  };
  const emptyText = keyword
    ? "没有匹配的 Skill。"
    : tab === "personal"
      ? "还没有个人 Skill，点击右上角导入。"
      : "还没有公共 Skill。";

  return (
    <PageWorkspace width="full">
      <div
        className="relative mx-auto flex w-full max-w-[1280px] flex-col gap-gutter-lg"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {dragging && canDrop && (
          <div
            role="status"
            className="pointer-events-none absolute inset-0 z-50 flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-light-primary/60 bg-light-surface/90 backdrop-blur-sm dark:border-dark-primary/60 dark:bg-dark-surface/90"
          >
            <Icon name="upload_file" size={34} className="text-light-primary dark:text-dark-primary" />
            <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">释放文件导入 Skill</p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              支持 .md / .zip，单包上限 20 MB
            </p>
          </div>
        )}
        <header className="flex flex-wrap items-start justify-between gap-gutter-lg border-b border-light-outline-variant pb-gutter-md dark:border-dark-outline-variant">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-gutter-md">
              <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">Skill 管理</h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-light-primary-container px-2 py-0.5 font-label text-label-sm text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">
                <span className="h-1.5 w-1.5 rounded-full bg-light-primary dark:bg-dark-primary" />
                {enabledCount} 个已启用
              </span>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              个人 Skill 仅自己可用；公共 Skill 由管理员发布，所有用户和游客可选择使用。
            </p>
          </div>
          {!guest && (
            <div className="flex flex-wrap items-center gap-gutter-sm">
              {canPublic && (
                <SelectField
                  label="导入范围"
                  value={importVisibility}
                  options={[{ value: "personal", label: "个人 Skill" }, { value: "public", label: "公共 Skill" }]}
                  onChange={(value) => setImportVisibility(value as SkillVisibility)}
                  className="!h-9 !rounded !px-3 !font-label !text-label-md"
                />
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setGithubOpen(true)}
                className="!h-9 !rounded !px-3 !font-label !text-label-md"
              >
                <Icon name="link" size={16} />
                GitHub
              </Button>
              <Button
                size="sm"
                onClick={chooseFile}
                disabled={importing}
                className="!h-9 !rounded !px-gutter-lg !font-label !text-label-md !font-medium"
              >
                <Icon name="upload_file" size={16} />
                {importing ? "导入中…" : "导入 Skill"}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept={SKILL_IMPORT_ACCEPT}
                className="hidden"
                onChange={(event) => void onFile(event.target.files?.[0] ?? null)}
              />
            </div>
          )}
        </header>

        <div className="grid items-start gap-gutter-lg lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="flex min-w-0 flex-col gap-gutter-lg">
            <div className="flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="inline-flex items-center gap-1 rounded-md border border-light-outline-variant bg-light-surface p-1 dark:border-dark-outline-variant dark:bg-dark-surface">
                {!guest && (
                  <Chip
                    active={tab === "personal"}
                    onClick={() => setTab("personal")}
                    className="!rounded !px-3 !py-1.5 !font-label !text-label-md"
                  >
                    我的 Skill
                  </Chip>
                )}
                <Chip
                  active={tab === "public"}
                  onClick={() => setTab("public")}
                  className="!rounded !px-3 !py-1.5 !font-label !text-label-md"
                >
                  公共 Skill
                </Chip>
              </div>
              <div className="flex flex-wrap items-center gap-gutter-md">
                <div className="relative hidden sm:block">
                  <Icon
                    name="search"
                    size={16}
                    className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-light-outline dark:text-dark-outline"
                  />
                  <TextInput
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                    placeholder="筛选 Skill..."
                    aria-label="筛选 Skill"
                    type="search"
                    className="!h-8 !w-48 !rounded !border-light-outline-variant !pl-8 !pr-3 !text-label-sm dark:!border-dark-outline-variant"
                  />
                </div>
                {!guest && (
                  <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                    {canPublic ? "个人 Skill · 不限量" : `个人 Skill ${personalCount}/10`}
                  </span>
                )}
              </div>
            </div>

            {loading && <ListSkeleton rows={5} />}
            {!loading && error && (
              <p className="py-section text-center font-label text-label-sm text-light-error-strong dark:text-dark-error">{error}</p>
            )}
            {!loading && !error && (
              <SkillList
                skills={filtered}
                selectedId={activeId}
                busyId={busyId}
                emptyText={emptyText}
                onSelect={setSelectedId}
                onToggle={(skill) => void toggle(skill)}
                onDelete={setDeleting}
                onPublish={canPublic ? (skill) => void publish(skill) : undefined}
              />
            )}
            {!guest && <SkillImportConstraints />}
          </section>

          <aside className="overflow-hidden rounded-md border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
            <SkillInspector
              skill={selected}
              onDelete={(skill) => setDeleting(skill)}
              onPublish={canPublic ? (skill) => void publish(skill) : undefined}
              publishing={Boolean(selected && busyId === selected.id)}
            />
          </aside>
        </div>
      </div>
      {githubOpen && (
        <SkillGitHubImportDialog
          canPublic={canPublic}
          onClose={() => setGithubOpen(false)}
          onImported={(skill) => {
            setGithubOpen(false);
            setTab(skill.visibility);
            setSelectedId(skill.id);
            setFilter("");
            toast.push("success", `已安装「${skill.name}」，下一轮生效`);
            void load();
          }}
        />
      )}
      {deleting && (
        <SkillDeleteDialog
          skillName={deleting.name}
          busy={busyId === deleting.id}
          onCancel={() => setDeleting(null)}
          onConfirm={() => void remove()}
        />
      )}
    </PageWorkspace>
  );
}
