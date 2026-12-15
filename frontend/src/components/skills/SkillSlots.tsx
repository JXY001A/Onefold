import { skillBrief, type Skill } from "../../lib/skills";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  skills: Skill[];
  selectedIds: string[];
  onRemove: (skill: Skill) => void;
};

/** 输入框内的已选 Skill 插槽：可点击移除。 */
export default function SkillSlots({ skills, selectedIds, onRemove }: Props) {
  const selected = skills.filter((skill) => selectedIds.includes(skill.id));
  if (selected.length === 0) return null;
  return (
    <div aria-label="已启用的 Skill" className="flex flex-wrap items-center gap-gutter-xs">
      {selected.map((skill) => (
        <span
          key={skill.id}
          title={skillBrief(skill) || skill.name}
          className="inline-flex items-center gap-1 rounded-full border border-light-primary/30 bg-light-primary-container py-0.5 pl-2 pr-0.5 font-label text-label-sm text-light-on-primary-container dark:border-dark-primary/30 dark:bg-dark-primary-container dark:text-dark-on-primary-container"
        >
          <Icon name="extension" size={12} className="shrink-0" />
          <span className="max-w-[160px] truncate">{skill.name}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`移除 ${skill.name}`}
            title="移除 Skill"
            onClick={() => onRemove(skill)}
            className="!h-5 !w-5 shrink-0 text-current hover:bg-light-primary/15 dark:hover:bg-dark-primary/20"
          >
            <Icon name="close" size={12} />
          </Button>
        </span>
      ))}
    </div>
  );
}
