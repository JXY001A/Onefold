import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { skillBrief, type Skill } from "../../lib/skills";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  skills: Skill[];
  selectedIds: string[];
  onToggle: (skill: Skill) => void;
  disabled?: boolean;
};

/** 工具栏显式 Skill 选择器：与输入 @ 共享候选，支持多选与键盘操作。 */
export default function SkillPickerMenu({ skills, selectedIds, onToggle, disabled = false }: Props) {
  const count = selectedIds.length;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label={count > 0 ? `选择 Skill，已选 ${count} 个` : "选择 Skill"}
          className="shrink-0 gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant"
        >
          <Icon name="extension" size={15} />
          Skill
          {count > 0 && (
            <span className="rounded-full bg-light-primary-container px-1.5 py-0.5 font-mono text-mono-sm text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">
              {count}
            </span>
          )}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          side="top"
          sideOffset={8}
          className="z-50 max-h-[300px] w-72 overflow-y-auto rounded-md border border-light-outline-variant bg-light-surface p-1 shadow-lg data-[state=open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container"
        >
          <DropdownMenu.Label className="px-2 py-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
            选择 Skill（可多选）
          </DropdownMenu.Label>
          {skills.length === 0 ? (
            <p className="px-2 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              暂无可用 Skill。
            </p>
          ) : (
            skills.map((skill) => {
              const selected = selectedIds.includes(skill.id);
              return (
                <DropdownMenu.CheckboxItem
                  key={skill.id}
                  checked={selected}
                  onSelect={(event) => event.preventDefault()}
                  onCheckedChange={() => onToggle(skill)}
                  className="flex cursor-pointer select-none items-start gap-2 rounded-sm px-2 py-1.5 font-label text-label-sm outline-none data-[highlighted]:bg-light-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-light-on-surface dark:text-dark-on-surface">{skill.name}</span>
                    {skillBrief(skill) && (
                      <span className="truncate font-body text-label-sm font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {skillBrief(skill)}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                    {skill.visibility === "public" ? "公共" : "个人"}
                  </span>
                  {selected && <Icon name="check" size={14} className="mt-0.5 shrink-0 text-light-primary dark:text-dark-primary" />}
                </DropdownMenu.CheckboxItem>
              );
            })
          )}
          <DropdownMenu.Separator className="my-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
          <div className="flex items-start gap-1.5 px-2 pb-1 pt-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
            <Icon name="lightbulb" size={13} className="mt-0.5 shrink-0" />
            <span>找不到？直接让 Agent 按名称或链接安装</span>
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
