import { useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { Skill, SkillVisibility } from "../../lib/skills";
import { importSkillFromGithub } from "../../lib/skills";
import Button from "../ui/button";
import { TextInput } from "../ui/form";
import Icon from "../ui/Icon";
import SelectField from "../ui/select";

type Props = {
  canPublic: boolean;
  onClose: () => void;
  onImported: (skill: Skill) => void;
};

const SCOPE_OPTIONS = [
  { value: "personal", label: "个人 Skill" },
  { value: "public", label: "公共 Skill" },
];

/** 从 GitHub 仓库或 tree URL 安装 Skill。 */
export default function SkillGitHubImportDialog({ canPublic, onClose, onImported }: Props) {
  const [url, setUrl] = useState("");
  const [visibility, setVisibility] = useState<SkillVisibility>("personal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const skill = await importSkillFromGithub(url.trim(), visibility);
      onImported(skill);
    } catch (exc) {
      setError((exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-dark-background/80" onClick={onClose} />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-light-outline-variant bg-light-surface p-gutter-lg dark:border-dark-outline-variant dark:bg-dark-surface"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                从 GitHub 安装
              </Dialog.Title>
              <p className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                支持仓库根目录、tree 子目录或 SKILL.md 的 blob 地址。
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭"
              onClick={onClose}
              className="rounded p-1 text-light-outline hover:text-light-on-surface dark:text-dark-outline dark:hover:text-dark-on-surface"
            >
              <Icon name="close" size={18} />
            </button>
          </div>

          <form onSubmit={submit} className="mt-gutter-md flex flex-col gap-gutter-md">
            <TextInput
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://github.com/owner/repo 或 /tree/main/skills/foo"
              autoFocus
              disabled={busy}
            />
            {canPublic && (
              <SelectField
                label="安装范围"
                value={visibility}
                options={SCOPE_OPTIONS}
                onChange={(value) => setVisibility(value as SkillVisibility)}
              />
            )}
            {error && <p className="font-body text-body-sm text-light-error-strong dark:text-dark-error">{error}</p>}
            <div className="flex justify-end gap-gutter-sm">
              <Button variant="ghost" size="sm" onClick={onClose}>
                取消
              </Button>
              <Button type="submit" size="sm" disabled={busy || !url.trim()}>
                {busy ? "安装中…" : "开始安装"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
