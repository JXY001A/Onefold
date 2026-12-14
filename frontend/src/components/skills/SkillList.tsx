import type { Skill } from "../../lib/skills";
import Button from "../ui/button";
import { Badge, EmptyText } from "../ui/kit";
import SelectableRow from "../ui/selectable-row";
import Switch from "../ui/switch";

type Props = {
  skills: Skill[];
  selectedId: string | null;
  busyId: string | null;
  emptyText?: string;
  onSelect: (id: string) => void;
  onToggle: (skill: Skill) => void;
  onDelete: (skill: Skill) => void;
};

/** Skill 列表：个人/公共、描述、脚本运行时与真实启停。 */
export default function SkillList({
  skills,
  selectedId,
  busyId,
  emptyText = "当前分组还没有 Skill。",
  onSelect,
  onToggle,
  onDelete,
}: Props) {
  if (skills.length === 0) return <EmptyText className="py-section text-center">{emptyText}</EmptyText>;

  return (
    <div className="overflow-hidden rounded border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface">
      {skills.map((skill) => {
        const active = skill.id === selectedId;
        return (
          <SelectableRow
            key={skill.id}
            selected={active}
            onSelect={() => onSelect(skill.id)}
            className={`flex flex-col gap-gutter-sm border-b border-light-outline-variant px-gutter-md py-gutter-md last:border-0 dark:border-dark-outline-variant ${
              active ? "bg-light-surface-container dark:bg-dark-surface-container" : "hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex min-w-0 flex-wrap items-center gap-gutter-sm">
                <span className="truncate font-mono text-body-sm text-light-on-surface dark:text-dark-on-surface">{skill.name}</span>
                <Badge>{skill.visibility === "public" ? "公共" : "个人"}</Badge>
                <Badge>{skill.version || "未标注版本"}</Badge>
                {skill.has_script && (
                  <Badge>{skill.script_runtimes.length ? skill.script_runtimes.join("/") : "含脚本"}</Badge>
                )}
                {skill.unsupported_scripts > 0 && <Badge>仅资源脚本 {skill.unsupported_scripts}</Badge>}
              </div>
              <div className="flex shrink-0 items-center gap-gutter-sm">
                <span className={`font-label text-label-sm ${skill.enabled ? "text-light-primary dark:text-dark-primary" : "text-light-on-surface-variant dark:text-dark-on-surface-variant"}`}>
                  {skill.enabled ? "已启用" : "已停用"}
                </span>
                {skill.can_manage && (
                  <span onClick={(event) => event.stopPropagation()}>
                    <Switch
                      checked={skill.enabled}
                      onCheckedChange={() => onToggle(skill)}
                      label={`${skill.enabled ? "停用" : "启用"} ${skill.name}`}
                      tone="primary"
                      disabled={busyId === skill.id}
                    />
                  </span>
                )}
              </div>
            </div>
            <p className="line-clamp-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {skill.description || "未填写描述"}
            </p>
            <div className="flex items-center justify-between gap-gutter-sm">
              <span className="font-mono text-mono-sm text-light-outline dark:text-dark-outline">
                {skill.visibility === "public" ? "公共 Skill" : "仅自己可见"}
              </span>
              {skill.can_manage && (
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-light-error dark:text-dark-error"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDelete(skill);
                  }}
                >
                  删除
                </Button>
              )}
            </div>
          </SelectableRow>
        );
      })}
    </div>
  );
}
