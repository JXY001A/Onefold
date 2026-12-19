import type { Skill } from "../../lib/skills";
import Button from "../ui/button";
import { EmptyText } from "../ui/kit";
import Icon from "../ui/Icon";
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
  /** 管理员将个人 Skill 上架为公共 */
  onPublish?: (skill: Skill) => void;
};

/** 卡片图标与色调按顺序轮换，对应设计稿的多色 Skill 图标块（全部取 Onefold 主题 token）。 */
const SKILL_ACCENTS = [
  {
    icon: "psychology",
    tone: "border-light-primary/25 bg-light-primary-container text-light-on-primary-container dark:border-dark-primary/30 dark:bg-dark-primary-container dark:text-dark-on-primary-container",
  },
  {
    icon: "auto_stories",
    tone: "border-light-context-3/25 bg-light-context-3/10 text-light-context-3 dark:border-dark-context-3/30 dark:bg-dark-context-3/10 dark:text-dark-context-3",
  },
  {
    icon: "description",
    tone: "border-light-context-5/25 bg-light-context-5/10 text-light-context-5 dark:border-dark-context-5/30 dark:bg-dark-context-5/10 dark:text-dark-context-5",
  },
  {
    icon: "palette",
    tone: "border-light-context-1/25 bg-light-context-1/10 text-light-context-1 dark:border-dark-context-1/30 dark:bg-dark-context-1/10 dark:text-dark-context-1",
  },
];

/** Skill 卡片网格：个人/公共、多色图标、描述、脚本运行时与真实启停。 */
export default function SkillList({
  skills,
  selectedId,
  busyId,
  emptyText = "当前分组还没有 Skill。",
  onSelect,
  onToggle,
  onDelete,
  onPublish,
}: Props) {
  if (skills.length === 0) {
    return (
      <div className="flex items-center justify-center rounded-md border border-dashed border-light-outline-variant px-gutter-md py-section dark:border-dark-outline-variant">
        <EmptyText className="text-center">{emptyText}</EmptyText>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-gutter-md md:grid-cols-2">
      {skills.map((skill, index) => {
        const active = skill.id === selectedId;
        const accent = SKILL_ACCENTS[index % SKILL_ACCENTS.length];
        return (
          <SelectableRow
            key={skill.id}
            selected={active}
            onSelect={() => onSelect(skill.id)}
            ariaLabel={`查看 ${skill.name}`}
            className={`group relative flex min-h-[212px] flex-col justify-between gap-gutter-md rounded-md border p-gutter-md transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-lg motion-reduce:transform-none motion-reduce:transition-none ${
              active
                ? "border-light-primary/60 bg-light-surface ring-1 ring-light-primary/20 hover:border-light-primary/70 dark:border-dark-primary/60 dark:bg-dark-surface dark:ring-dark-primary/20"
                : "border-light-outline-variant bg-light-surface hover:bg-light-surface-container-low dark:border-dark-outline-variant dark:bg-dark-surface dark:hover:bg-dark-surface-container-low"
            }`}
          >
            <div className="flex flex-col gap-gutter-md">
              <div className="flex items-start justify-between gap-gutter-sm">
                <div className="flex min-w-0 items-center gap-gutter-md">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-transform duration-200 group-hover:scale-105 ${accent.tone}`}
                  >
                    <Icon name={accent.icon} size={18} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate font-mono text-label-lg font-medium text-light-on-surface dark:text-dark-on-surface">
                      {skill.name}
                    </h2>
                    <span className="font-mono text-label-xs text-light-outline dark:text-dark-outline">
                      {skill.version || "未标注版本"}
                    </span>
                  </div>
                </div>
                <span className="shrink-0" onClick={(event) => event.stopPropagation()}>
                  {skill.can_manage ? (
                    <Switch
                      checked={skill.enabled}
                      onCheckedChange={() => onToggle(skill)}
                      label={`${skill.enabled ? "停用" : "启用"} ${skill.name}`}
                      tone="primary"
                      disabled={busyId === skill.id}
                    />
                  ) : (
                    <span
                      className={`font-label text-label-xs ${
                        skill.enabled
                          ? "text-light-primary dark:text-dark-primary"
                          : "text-light-outline dark:text-dark-outline"
                      }`}
                    >
                      {skill.enabled ? "已启用" : "已停用"}
                    </span>
                  )}
                </span>
              </div>
              <p className="line-clamp-3 font-body text-label-md leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {skill.description || "未填写描述"}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-t border-light-outline-variant/70 pt-gutter-sm dark:border-dark-outline-variant/70">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="rounded border border-light-outline-variant bg-light-surface-container-low px-2 py-0.5 font-label text-label-xs text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-on-surface-variant">
                  {skill.visibility === "public" ? "公共" : "个人"}
                </span>
                {skill.has_script ? (
                  <span className="rounded border border-light-primary/20 bg-light-primary-container px-2 py-0.5 font-mono text-label-xs text-light-on-primary-container dark:border-dark-primary/25 dark:bg-dark-primary-container dark:text-dark-on-primary-container">
                    {skill.script_runtimes.length ? skill.script_runtimes.join(" / ") : "含脚本"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-label text-label-xs text-light-outline dark:text-dark-outline">
                    <Icon name={skill.visibility === "public" ? "public" : "lock"} size={13} />
                    {skill.visibility === "public" ? "所有用户可见" : "仅自己可见"}
                  </span>
                )}
                {skill.unsupported_scripts > 0 && (
                  <span className="rounded border border-light-warning/30 bg-light-warning-container px-2 py-0.5 font-label text-label-xs text-light-warning-strong dark:border-dark-warning/30 dark:bg-dark-warning-container dark:text-dark-on-warning-container">
                    仅资源脚本 {skill.unsupported_scripts}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {onPublish && skill.visibility === "personal" && (
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={busyId === skill.id}
                    onClick={(event) => {
                      event.stopPropagation();
                      onPublish(skill);
                    }}
                    className="!h-6 !px-2 !py-0 !font-label !text-label-xs"
                  >
                    上架公共
                  </Button>
                )}
                {skill.can_manage && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(skill);
                    }}
                    className="!px-2 !py-0.5 !font-label !text-label-sm text-light-outline opacity-100 transition-opacity duration-state-change hover:!bg-light-surface-container-high hover:!text-light-error-strong lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 dark:text-dark-outline dark:hover:!bg-dark-surface-container-high dark:hover:!text-dark-error"
                  >
                    删除
                  </Button>
                )}
              </div>
            </div>
          </SelectableRow>
        );
      })}
    </div>
  );
}
