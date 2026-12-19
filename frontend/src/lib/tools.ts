/** 工具展示用的类型与文案：结构化结果与通用展示元数据。 */

import type { RunPlan } from "./planTypes";
import type { FileRef } from "./files";

/** 一条搜索命中（知识库片段也复用标题/站点/摘要字段） */
export type ToolItem = {
  title?: string;
  url?: string;
  site?: string;
  date?: string;
  snippet?: string;
  name?: string;
  kind?: string;
  size?: number;
};

/** 后端统一写入的展示信息；新增工具无需前端猜字段 */
export type ToolDisplay = {
  label?: string;
  kind?: string;
  target?: string;
};

/** 工具的结构化结果（后端 tool_calls.data_json / SSE detail） */
export type ToolData = {
  kind?:
    | "search"
    | "fetch"
    | "plan"
    | "knowledge_page_search"
    | "knowledge_page_read"
    | "knowledge_page_draft"
    | "knowledge_page_meta_updated"
    | "knowledge_taxonomy"
    | "knowledge_confirmation"
    | "chart"
    | "chart_error";
  source?: string;
  query?: string;
  url?: string;
  path?: string;
  title?: string;
  chars?: number;
  bytes?: number;
  total_lines?: number;
  exit_code?: number;
  timed_out?: boolean;
  stdout?: string;
  stderr?: string;
  items?: ToolItem[];
  snippet?: string;
  plan?: RunPlan;
  artifacts?: FileRef[];
  files?: FileRef[];
  page_id?: string;
  chart_id?: string;
  chart_type?: string;
  spec?: unknown;
  /** chart_error 校验失败明细 */
  errors?: string[];
  version_id?: string;
  version_no?: number;
  version_status?: string;
  format?: string;
  action?: "create" | "update" | string;
  change_summary?: string;
  batch_id?: string | null;
  conversation_id?: string | null;
  preview_url?: string;
  summary?: string;
  action_id?: string;
  action_type?: string;
  details?: string[];
  status?: string;
  result?: Record<string, unknown>;
  error?: string | null;
  confirm_label?: string;
  display?: ToolDisplay;
};

export const TOOL_LABEL: Record<string, string> = {
  web_search: "联网搜索",
  fetch_url: "读取网页",
  search_knowledge: "检索知识库",
  conversation_history: "回查历史",
  memory_search: "检索记忆",
  read_file: "读取文件",
  list_files: "列出目录",
  write_file: "写入文件",
  read_attachment: "读取附件",
  analyze_image: "分析图片",
  run_code: "执行代码",
  run_skill_script: "执行技能脚本",
  install_github_skill: "安装 Skill",
  list_knowledge_pages: "列出知识页",
  read_knowledge_page: "读取知识页",
  save_knowledge_page_draft: "保存知识页草稿",
  update_knowledge_page_meta: "更新知识页信息",
  manage_knowledge_taxonomy: "管理知识库结构",
  todo_write: "更新计划",
};

const NAME_KIND: Record<string, string> = {
  web_search: "web_search",
  fetch_url: "web_fetch",
  search_knowledge: "knowledge_search",
  conversation_history: "history",
  memory_search: "memory_search",
  read_file: "file_read",
  list_files: "file_list",
  write_file: "file_write",
  read_attachment: "attachment_read",
  analyze_image: "image_analyze",
  run_code: "code",
  run_skill_script: "skill_script",
  install_github_skill: "skill_install",
  list_knowledge_pages: "knowledge_page_search",
  read_knowledge_page: "knowledge_page_read",
  save_knowledge_page_draft: "knowledge_page_draft",
  update_knowledge_page_meta: "knowledge_page_meta_updated",
  manage_knowledge_taxonomy: "knowledge_taxonomy",
  todo_write: "plan",
};

export function toolLabel(name: string, data?: ToolData): string {
  return data?.display?.label || TOOL_LABEL[name] || name;
}

/** 统一工具种类：优先后端 display.kind，兼容旧数据的 kind/source/工具名。 */
export function toolKind(name: string, data?: ToolData): string {
  if (data?.display?.kind) return data.display.kind;
  if (data?.kind === "fetch" || name === "fetch_url") return "web_fetch";
  if (data?.kind === "search") {
    return data.source === "knowledge" || name === "search_knowledge"
      ? "knowledge_search"
      : "web_search";
  }
  if (data?.kind === "plan" || name === "todo_write") return "plan";
  if (data?.kind === "knowledge_page_draft") return "knowledge_page_draft";
  if (data?.kind === "knowledge_confirmation") return "knowledge_confirmation";
  if (data?.kind === "knowledge_page_meta_updated") return "knowledge_page_meta_updated";
  if (data?.kind === "knowledge_taxonomy") return "knowledge_taxonomy";
  return NAME_KIND[name] ?? name;
}

/** 只统计联网搜索/抓取的网页数；知识库、文件列表等不算网页。 */
export function hitCount(data?: ToolData, name?: string): number {
  const kind = toolKind(name ?? "", data);
  if (kind === "web_fetch") return 1;
  if (kind === "web_search") return data?.items?.length ?? 0;
  return 0;
}

/** 参数里最能说明「干了啥」的那一项；后端 display 优先，兼容旧数据字段。 */
export function toolTarget(args?: string, data?: ToolData): string {
  if (data?.display?.target) return data.display.target;
  if (data?.query) return data.query;
  if (data?.url) return data.url;
  if (data?.path) return data.path;
  if (!args) return "";
  try {
    const parsed = JSON.parse(args) as {
      query?: string;
      url?: string;
      path?: string;
      attachment_id?: string;
      language?: string;
      script?: string;
      skill_id?: string;
      goal?: string;
    };
    if (parsed.attachment_id) return parsed.attachment_id;
    if (parsed.query) return parsed.query;
    if (parsed.url) return parsed.url;
    if (parsed.path) return parsed.path;
    if (parsed.script) return parsed.script;
    if (parsed.language) return `${parsed.language} 代码`;
    if (parsed.skill_id) return parsed.skill_id;
    return parsed.goal ?? "";
  } catch {
    return "";
  }
}

/** 压成一行并截断，列表里不换行 */
export function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
