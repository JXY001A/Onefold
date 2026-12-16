import type { KnowledgeCategory, KnowledgePageSummary } from "./knowledge";
import type { Skill } from "./skills";
import { skillBrief } from "./skills";

export const MENTION_ROOT_SKILLS = "__mention_skills__";
export const MENTION_ROOT_KNOWLEDGE = "__mention_knowledge__";
export const MENTION_UNCATEGORIZED = "__mention_uncategorized__";

export type MentionFolderType = "skills" | "knowledge" | "category" | "uncategorized";

export type MentionRow =
  | {
      kind: "folder";
      id: string;
      folderType: MentionFolderType;
      label: string;
      depth: number;
      expanded: boolean;
      count: number;
    }
  | {
      kind: "skill";
      id: string;
      skill: Skill;
      label: string;
      description: string;
      depth: number;
    }
  | {
      kind: "page";
      id: string;
      page: KnowledgePageSummary;
      label: string;
      description: string;
      depth: number;
    };

type BuildOptions = {
  skills: Skill[];
  pages: KnowledgePageSummary[];
  categories: KnowledgeCategory[];
  query: string;
  expanded: Set<string>;
};

function matchesPage(page: KnowledgePageSummary, q: string): boolean {
  if (!q) return true;
  return `${page.title} ${page.summary} ${page.category_path} ${page.tags.join(" ")}`.toLowerCase().includes(q);
}

/** 构建 @ 选择器级联树：技能 / 知识库 -> 分类 -> 文档。 */
export function buildMentionRows({ skills, pages, categories, query, expanded }: BuildOptions): MentionRow[] {
  const q = query.trim().toLowerCase();
  const forceExpand = q.length > 0;
  const isExpanded = (id: string) => forceExpand || expanded.has(id);

  const matchedSkills = skills
    .filter((skill) => !q || `${skill.name} ${skill.description}`.toLowerCase().includes(q))
    .slice(0, 30);
  const matchedPages = pages.filter(
    (page) => page.status !== "archived" && matchesPage(page, q),
  );

  const activeCategories = categories.filter((c) => c.status === "active");
  const categoryIds = new Set(activeCategories.map((c) => c.id));
  const pagesByCategory = new Map<string, KnowledgePageSummary[]>();
  const uncategorized: KnowledgePageSummary[] = [];
  matchedPages.forEach((page) => {
    if (page.category_id && categoryIds.has(page.category_id)) {
      const list = pagesByCategory.get(page.category_id) ?? [];
      list.push(page);
      pagesByCategory.set(page.category_id, list);
    } else {
      uncategorized.push(page);
    }
  });
  pagesByCategory.forEach((list) => list.sort((a, b) => a.title.localeCompare(b.title, "zh-CN")));
  uncategorized.sort((a, b) => a.title.localeCompare(b.title, "zh-CN"));

  const pageRow = (page: KnowledgePageSummary, depth: number): MentionRow => ({
    kind: "page",
    id: `page:${page.id}`,
    page,
    label: page.title,
    description: `${page.category_path || "未分类"} · v${page.version_no}`,
    depth,
  });

  const buildCategory = (cat: KnowledgeCategory, depth: number): { flow: MentionRow[]; count: number } | null => {
    const own = pagesByCategory.get(cat.id) ?? [];
    const children = activeCategories
      .filter((c) => c.parent_id === cat.id)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "zh-CN"))
      .map((child) => buildCategory(child, depth + 1))
      .filter((item): item is { flow: MentionRow[]; count: number } => Boolean(item));
    const count = own.length + children.reduce((sum, item) => sum + item.count, 0);
    if (count === 0) return null;
    const open = isExpanded(cat.id);
    const row: MentionRow = {
      kind: "folder",
      id: cat.id,
      folderType: "category",
      label: cat.name,
      depth,
      expanded: open,
      count,
    };
    const flow: MentionRow[] = [row];
    if (open) {
      children.forEach((child) => flow.push(...child.flow));
      own.forEach((page) => flow.push(pageRow(page, depth + 1)));
    }
    return { flow, count };
  };

  const rows: MentionRow[] = [];
  if (matchedSkills.length > 0) {
    const open = isExpanded(MENTION_ROOT_SKILLS);
    rows.push({
      kind: "folder",
      id: MENTION_ROOT_SKILLS,
      folderType: "skills",
      label: "技能",
      depth: 0,
      expanded: open,
      count: matchedSkills.length,
    });
    if (open) {
      matchedSkills.forEach((skill) =>
        rows.push({
          kind: "skill",
          id: `skill:${skill.id}`,
          skill,
          label: skill.name,
          description: skillBrief(skill),
          depth: 1,
        }),
      );
    }
  }

  const roots = activeCategories
    .filter((c) => !c.parent_id)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, "zh-CN"));
  const categoryFlows: MentionRow[] = [];
  let knowledgeCount = uncategorized.length;
  roots.forEach((root) => {
    const built = buildCategory(root, 1);
    if (built) {
      categoryFlows.push(...built.flow);
      knowledgeCount += built.count;
    }
  });
  if (knowledgeCount > 0) {
    const open = isExpanded(MENTION_ROOT_KNOWLEDGE);
    rows.push({
      kind: "folder",
      id: MENTION_ROOT_KNOWLEDGE,
      folderType: "knowledge",
      label: "知识库",
      depth: 0,
      expanded: open,
      count: knowledgeCount,
    });
    if (open) {
      rows.push(...categoryFlows);
      if (uncategorized.length > 0) {
        const uncategorizedOpen = isExpanded(MENTION_UNCATEGORIZED);
        rows.push({
          kind: "folder",
          id: MENTION_UNCATEGORIZED,
          folderType: "uncategorized",
          label: "未分类",
          depth: 1,
          expanded: uncategorizedOpen,
          count: uncategorized.length,
        });
        if (uncategorizedOpen) {
          uncategorized.forEach((page) => rows.push(pageRow(page, 2)));
        }
      }
    }
  }
  return rows;
}
