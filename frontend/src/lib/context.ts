/** 会话面板上下文洞察接口：最近 Run、步骤明细与条目回源。 */

import { apiRequest } from "./http";

export type ContextPrecision = "exact" | "ref" | "preview";

export type ContextItem = {
  id: string;
  type: string;
  title: string;
  tokens: number;
  chars: number;
  preview: string;
  precision: ContextPrecision;
  source: Record<string, unknown>;
  content?: string;
  tool_name?: string;
  tool_args?: string | null;
  tool_call_id?: string | null;
  elapsed_ms?: number | null;
  round_no?: number;
  detail_run_id?: string;
  detail_step?: number;
  detail_item_id?: string;
};

export type ContextCategory = {
  key: string;
  label: string;
  tokens: number;
  pct: number;
  items: ContextItem[];
};

export type ContextCategorySummary = Omit<ContextCategory, "items"> & {
  item_count: number;
};

export type ContextStepSummary = {
  step: number;
  elapsed_ms: number;
  tokens_in: number;
  tokens_out: number;
  cache_hit_tokens: number | null;
  cache_miss_tokens: number | null;
  estimated: boolean;
  truncated: boolean;
  categories: ContextCategorySummary[];
};

export type ContextRunCategory = {
  key: string;
  label: string;
  tokens: number;
};

export type ContextRun = {
  run_id: string;
  turn_no: number;
  steps: number;
  duration_ms: number | null;
  delta_categories: ContextRunCategory[];
  delta_tokens: number;
  has_snapshot: boolean;
};

export type ContextLatest = {
  conversation_id: string;
  runs: ContextRun[];
  latest_run_id: string | null;
};

export type ContextRunDetail = {
  run: {
    id: string;
    turn_no: number;
    model: string;
    started_at: string | null;
  };
  steps: ContextStepSummary[];
  timing: {
    model_ms: number;
    tool_ms: number;
    total_ms: number;
    step_model_ms: number[];
  };
  window_tokens: number;
  step: {
    step: number;
    elapsed_ms: number;
    tokens_in: number;
    tokens_out: number;
    cache_hit_tokens: number | null;
    cache_miss_tokens: number | null;
    estimated: boolean;
    truncated: boolean;
    payload: {
      version: number;
      step: number;
      usage?: Record<string, unknown>;
      categories?: ContextCategory[];
      truncated?: boolean;
    };
  } | null;
};

export type ContextCumulative = {
  categories: ContextCategory[];
};

export type ContextItemDetail = {
  item: ContextItem;
  content: string;
  source_alive: boolean;
  precision: ContextPrecision;
  elapsed_ms?: number | null;
};

export function fetchLatestContext(conversationId: string): Promise<ContextLatest> {
  return apiRequest<ContextLatest>(
    `/api/conversations/${encodeURIComponent(conversationId)}/context/latest`,
    { cache: "no-store" },
  );
}

export function fetchCumulativeContext(runId: string): Promise<ContextCumulative> {
  return apiRequest<ContextCumulative>(
    `/api/runs/${encodeURIComponent(runId)}/context/cumulative`,
    { cache: "no-store" },
  );
}

export function fetchRunContext(runId: string, step?: number): Promise<ContextRunDetail> {
  const query = step ? `?step=${step}` : "";
  return apiRequest<ContextRunDetail>(
    `/api/runs/${encodeURIComponent(runId)}/context${query}`,
    { cache: "no-store" },
  );
}

export function fetchContextItem(
  runId: string,
  step: number,
  itemId: string,
): Promise<ContextItemDetail> {
  return apiRequest<ContextItemDetail>(
    `/api/runs/${encodeURIComponent(runId)}/context/steps/${step}/items/${encodeURIComponent(itemId)}`,
    { cache: "no-store" },
  );
}
