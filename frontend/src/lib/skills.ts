import { apiRequest } from "./http";

export type SkillVisibility = "personal" | "public";

/** 导入文件接受的扩展名与前端预校验（后端仍会再次校验） */
export const SKILL_IMPORT_ACCEPT = ".md,.markdown,.zip";
export function isSkillImportFile(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith(".md") || lower.endsWith(".markdown") || lower.endsWith(".zip");
}

export type Skill = {
  id: string;
  name: string;
  version: string | null;
  description: string;
  summary?: string;
  visibility: SkillVisibility;
  enabled: boolean;
  status: string;
  has_script: boolean;
  script_runtimes: string[];
  unsupported_scripts: number;
  created_by: string | null;
  is_owner: boolean;
  can_manage: boolean;
  updated_at: string | null;
};

const SKILL_SUMMARY_MAX = 25;

/** 选择弹窗的一句话简介：兜底截断，确保不超 25 字且单行展示。 */
export function skillBrief(skill: Skill): string {
  const raw = `${skill.summary || skill.description || ""}`.replace(/\s+/g, " ").trim();
  if (!raw) return "";
  return raw.length <= SKILL_SUMMARY_MAX ? raw : `${raw.slice(0, SKILL_SUMMARY_MAX - 1)}…`;
}

export type ConversationSkills = {
  initialized: boolean;
  selected: Skill[];
  available: Skill[];
  default_ids: string[];
};

export function fetchSkills(visibility: "all" | SkillVisibility = "all"): Promise<Skill[]> {
  return apiRequest<Skill[]>(`/api/skills?visibility=${visibility}`);
}

export function fetchConversationSkills(id: string): Promise<ConversationSkills> {
  return apiRequest<ConversationSkills>(`/api/conversations/${id}/skills`);
}

export function updateConversationSkills(id: string, skillIds: string[]): Promise<{ selected: Skill[] }> {
  return apiRequest(`/api/conversations/${id}/skills`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ skill_ids: skillIds }),
  });
}

export function importSkillFromGithub(url: string, visibility: SkillVisibility): Promise<Skill> {
  return apiRequest<Skill>("/api/skills/import/github", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, visibility }),
  });
}

export function importSkill(file: File, visibility: SkillVisibility): Promise<Skill> {
  const form = new FormData();
  form.append("file", file);
  form.append("visibility", visibility);
  return apiRequest<Skill>("/api/skills/import", { method: "POST", body: form });
}

export function setSkillEnabled(id: string, enabled: boolean): Promise<Skill> {
  return apiRequest(`/api/skills/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}

export function deleteSkill(id: string): Promise<unknown> {
  return apiRequest(`/api/skills/${id}`, { method: "DELETE" });
}

/** 管理员将自己的个人 Skill 上架为公共 Skill */
export function publishSkill(id: string): Promise<Skill> {
  return apiRequest<Skill>(`/api/skills/${id}/publish`, { method: "POST" });
}
