import type { Skill } from "./skills";

/** @ 触发时按名称/描述过滤，最多展示 8 条。 */
export function mentionCandidates(skills: Skill[], query: string): Skill[] {
  const q = query.trim().toLowerCase();
  return skills
    .filter((skill) => {
      if (!q) return true;
      return `${skill.name} ${skill.description}`.toLowerCase().includes(q);
    })
    .slice(0, 8);
}
