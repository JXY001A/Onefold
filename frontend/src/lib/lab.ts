/** Lab 只读接口：Run 列表 / 详情 / 同任务 Diff。 */

import { apiRequest } from "./http";

export type LabRun = {
  id: string;
  task_hash: string | null;
  question: string;
  spec_preset: string | null;
  model: string | null;
  status: string;
  started_at: string | null;
  ended_at: string | null;
  duration_ms: number | null;
  tokens_in: number;
  tokens_out: number;
  cost: number | null;
  pricing_version: string | null;
  usage_estimated: boolean;
  citations: number;
  trace_steps: number;
};

export type LabTraceStep = {
  step: number;
  kind: string;
  name: string;
  elapsed_ms: number;
  tokens_in: number;
  tokens_out: number;
  cost: number | null;
  error: string | null;
  meta: Record<string, unknown>;
};

export type LabCitation = {
  id: string;
  kind?: string;
  document_id?: string;
  filename?: string;
  page?: number | null;
  heading_path?: string;
  snippet?: string;
  url?: string;
  valid: boolean;
};

export type LabDetail = {
  run: LabRun;
  spec: Record<string, unknown>;
  trace: LabTraceStep[];
  citations: LabCitation[];
  answer: string;
};

export type DiffItem = {
  key: string;
  left: unknown;
  right: unknown;
  delta: number | null;
  status: "same" | "changed" | "missing";
  detail: unknown;
};

export type DiffSection = { section: string; items: DiffItem[] };

export type LabDiff = {
  comparable: boolean;
  task_hash: string | null;
  controls: { history: string; memory: string; corpus: string };
  confounders: string[];
  left: { run: LabRun; spec: Record<string, unknown> };
  right: { run: LabRun; spec: Record<string, unknown> };
  sections: DiffSection[];
};

export function fetchRuns(taskHash?: string | null): Promise<LabRun[]> {
  const query = new URLSearchParams({ limit: "30" });
  if (taskHash) query.set("task_hash", taskHash);
  return apiRequest<LabRun[]>(`/api/lab/runs?${query.toString()}`);
}

export function fetchRun(runId: string): Promise<LabDetail> {
  return apiRequest<LabDetail>(`/api/lab/runs/${encodeURIComponent(runId)}`);
}

export function fetchDiff(left: string, right: string): Promise<LabDiff> {
  const query = new URLSearchParams({ left, right });
  return apiRequest<LabDiff>(`/api/lab/runs/diff?${query.toString()}`);
}

/** Trace kind 到用户可读名称；前端不展示内部英文枚举。 */
export const TRACE_LABEL: Record<string, string> = {
  context: "准备上下文",
  retrieval: "检索知识",
  model: "分析并生成回答",
  tool: "使用工具",
  citation: "核对来源",
  fallback: "能力降级",
};
