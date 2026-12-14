import type { Skill } from "../../lib/skills";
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
    <div className="flex flex-wrap items-center gap-1">
      {selected.map((skill) => (
        <span
          key={skill.id}
          className="inline-flex items-center gap-1 rounded-full border border-light-primary/30 bg-light-primary-container px-2 py-0.5 font-label text-label-sm text-light-on-primary-container dark:border-dark-primary/30 dark:bg-dark-primary-container dark:text-dark-on-primary-container"
        >
          <Icon name="extension" size={12} />
          {skill.name}
          <button
            type="button"
            aria-label={`移除 ${skill.name}`}
            onClick={() => onRemove(skill)}
            className="rounded-full p-0.5 opacity-70 hover:opacity-100"
          >
            <Icon name="close" size={12} />
          </button>
        </span>
      ))}
    </div>
  );
}
