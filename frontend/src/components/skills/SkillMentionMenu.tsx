import { skillBrief, type Skill } from "../../lib/skills";
import Icon from "../ui/Icon";

type Props = {
  skills: Skill[];
  selectedIds: string[];
  query: string;
  activeIndex: number;
  onPick: (skill: Skill) => void;
};

/** 输入框内 @ 触发的小弹窗；已选 Skill 不重复展示。 */
export default function SkillMentionMenu({ skills, selectedIds, query, activeIndex, onPick }: Props) {
  return (
    <div
      role="listbox"
      aria-label="选择要使用的 Skill"
      className="absolute bottom-full left-0 right-0 z-40 mb-2 max-h-[260px] overflow-y-auto rounded-md border border-light-outline-variant bg-light-surface p-1 shadow-lg dark:border-dark-outline-variant dark:bg-dark-surface-container"
    >
      <div className="px-2 py-1 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
        @ {query ? `“${query}”` : "选择 Skill"}
      </div>
      {skills.length === 0 ? (
        <p className="px-2 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          没有可添加的 Skill。
        </p>
      ) : (
        skills.map((skill, index) => (
          <button
            key={skill.id}
            type="button"
            role="option"
            aria-selected={index === activeIndex}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(skill)}
            className={`flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left font-label text-label-sm outline-none ${
              index === activeIndex
                ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
                : "text-light-on-surface hover:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
            }`}
          >
            <Icon name="extension" size={14} className="shrink-0" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{skill.name}</span>
              {skillBrief(skill) && (
                <span className="truncate font-body text-label-sm font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {skillBrief(skill)}
                </span>
              )}
            </span>
            {selectedIds.includes(skill.id) && <Icon name="check" size={14} className="shrink-0" />}
            <span className="shrink-0 font-mono text-mono-sm text-light-outline dark:text-dark-outline">
              {skill.visibility === "public" ? "公共" : "个人"}
            </span>
          </button>
        ))
      )}
      <div className="mt-1 flex items-start gap-1.5 border-t border-light-outline-variant px-2 pb-1 pt-2 font-label text-label-sm text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
        <Icon name="lightbulb" size={13} className="mt-0.5 shrink-0" />
        <span>找不到？直接让 Agent 按名称或链接安装</span>
      </div>
    </div>
  );
}
