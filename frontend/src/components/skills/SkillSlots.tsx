import { skillBrief, type Skill } from "../../lib/skills";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  skills: Skill[];
  selectedIds: string[];
  onRemove: (skill: Skill) => void;
};

/** 输入框内的已选 Skill 语义芯片：可点击移除。 */
export default function SkillSlots({ skills, selectedIds, onRemove }: Props) {
  const selected = skills.filter((skill) => selectedIds.includes(skill.id));
  if (selected.length === 0) return null;
  return (
    <span aria-label="已启用的 Skill" className="contents">
      {selected.map((skill) => (
        <span
          key={skill.id}
          title={skillBrief(skill) || skill.name}
          className="inline-flex h-[26px] max-w-[240px] items-center gap-1.5 rounded bg-light-chip-skill-bg pl-2 pr-1 font-label text-[12.5px] font-medium leading-none text-light-chip-skill-fg dark:bg-dark-chip-skill-bg dark:text-dark-chip-skill-fg"
        >
          <Icon name="extension" size={13} className="shrink-0" />
          <span className="truncate">{skill.name}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`移除 ${skill.name}`}
            title="移除 Skill"
            onClick={() => onRemove(skill)}
            className="!h-4 !w-4 shrink-0 !rounded-sm !p-0 !text-current opacity-70 hover:!bg-black/5 hover:!text-current hover:opacity-100 dark:hover:!bg-white/10"
          >
            <Icon name="close" size={11} />
          </Button>
        </span>
      ))}
    </span>
  );
}
