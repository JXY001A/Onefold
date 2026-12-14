import { useCallback, useEffect, useRef, useState } from "react";
import PageWorkspace from "../components/pages/PageWorkspace";
import SkillDeleteDialog from "../components/skills/SkillDeleteDialog";
import SkillGitHubImportDialog from "../components/skills/SkillGitHubImportDialog";
import SkillImportConstraints from "../components/skills/SkillImportConstraints";
import SkillInspector from "../components/skills/SkillInspector";
import SkillList from "../components/skills/SkillList";
import Button from "../components/ui/button";
import Chip from "../components/ui/chip";
import Icon from "../components/ui/Icon";
import { PageHeader } from "../components/ui/kit";
import SelectField from "../components/ui/select";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  deleteSkill,
  fetchSkills,
  importSkill,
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importVisibility, setImportVisibility] = useState<SkillVisibility>("personal");
  const [deleting, setDeleting] = useState<Skill | null>(null);
  const [githubOpen, setGithubOpen] = useState(false);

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
  const personalCount = skills.filter((skill) => skill.visibility === "personal").length;
  const activeId = visible.some((skill) => skill.id === selectedId) ? selectedId : visible[0]?.id ?? null;
  const selected = visible.find((skill) => skill.id === activeId) ?? null;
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
    setImporting(true);
    try {
      const skill = await importSkill(file, guest ? "personal" : importVisibility);
      toast.push("success", `已导入「${skill.name}」`);
      setTab(skill.visibility);
      setSelectedId(skill.id);
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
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
  return (
    <PageWorkspace aside={<SkillInspector skill={selected} />}>
      <div className="flex flex-col gap-gutter-lg">
        <PageHeader
          title="Skill 管理"
          desc="个人 Skill 仅自己可用；公共 Skill 由管理员发布，所有用户和游客可选择使用。"
          actions={
            !guest ? (
              <div className="flex flex-wrap items-center gap-gutter-sm">
                {canPublic && (
                  <SelectField
                    label="导入范围"
                    value={importVisibility}
                    options={[{ value: "personal", label: "个人 Skill" }, { value: "public", label: "公共 Skill" }]}
                    onChange={(value) => setImportVisibility(value as SkillVisibility)}
                  />
                )}
                <Button size="sm" onClick={chooseFile} disabled={importing}>
                  <Icon name="upload_file" size={16} />
                  {importing ? "导入中…" : "导入 Skill"}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => setGithubOpen(true)}>
                  <Icon name="link" size={16} />
                  GitHub
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".md,.markdown,.zip"
                  className="hidden"
                  onChange={(event) => void onFile(event.target.files?.[0] ?? null)}
                />
              </div>
            ) : null
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-1">
            {!guest && <Chip active={tab === "personal"} onClick={() => setTab("personal")}>我的 Skill</Chip>}
            <Chip active={tab === "public"} onClick={() => setTab("public")}>公共 Skill</Chip>
          </div>
          {!guest && (
            <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">
              {canPublic ? "个人 Skill 不限量" : `个人 Skill ${personalCount}/10`}
            </span>
          )}
        </div>

        {loading && <p className="py-section text-center font-label text-label-sm text-light-outline dark:text-dark-outline">加载中…</p>}
        {!loading && error && <p className="py-section text-center font-label text-label-sm text-light-error dark:text-dark-error">{error}</p>}
        {!loading && !error && (
          <SkillList
            skills={visible}
            selectedId={activeId}
            busyId={busyId}
            emptyText={tab === "personal" ? "还没有个人 Skill，点击右上角导入。" : "还没有公共 Skill。"}
            onSelect={setSelectedId}
            onToggle={(skill) => void toggle(skill)}
            onDelete={setDeleting}
          />
        )}
        {!guest && <SkillImportConstraints />}
      </div>
      {githubOpen && (
        <SkillGitHubImportDialog
          canPublic={canPublic}
          onClose={() => setGithubOpen(false)}
          onImported={(skill) => {
            setGithubOpen(false);
            setTab(skill.visibility);
            setSelectedId(skill.id);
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
