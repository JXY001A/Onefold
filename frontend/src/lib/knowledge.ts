/** 个人知识库 API：页面、版本、分类、专题集、标签与导入。 */

import { apiRequest as request } from "./http";

export type KnowledgeFormat = "markdown" | "html";
export type KnowledgeScope = "personal" | "public";
export type KnowledgeSearchScope = KnowledgeScope | "all";
export type KnowledgeStatus = "inbox" | "draft" | "published" | "archived";
export type KnowledgeVersionStatus = "pending" | "published" | "superseded" | "discarded";

export type KnowledgeCategory = {
  id: string;
  parent_id: string | null;
  name: string;
  description: string;
  aliases: string[];
  sort_order: number;
  status: string;
  created_by: string;
  page_count: number;
  children: KnowledgeCategory[];
  created_at: string;
  updated_at: string;
};

export type KnowledgeCollection = {
  id: string;
  title: string;
  description: string;
  kind: string;
  status: string;
  page_count?: number;
  created_at: string;
  updated_at: string;
};

export type KnowledgePageSummary = {
  id: string;
  title: string;
  summary: string;
  format: KnowledgeFormat;
  status: KnowledgeStatus;
  visibility: "private" | "public";
  category_id: string | null;
  category_name: string;
  category_path: string;
  tags: string[];
  collections: { id: string; title: string }[];
  current_published_version_id: string | null;
  pending_version_id: string | null;
  has_pending: boolean;
  version_no: number;
  latest_version_no: number;
  source_type: string;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  archived_at: string | null;
  index_status: "ready" | "pending" | "failed" | null;
  /** 索引构建失败时的错误摘要（仅 failed 时有值） */
  index_error?: string | null;
  scope: KnowledgeScope;
  is_public_copy: boolean;
  source_page_id: string | null;
  source_version_id: string | null;
  published_by: string | null;
  readonly: boolean;
  publication: {
    page_id: string;
    version_id: string | null;
    source_version_id: string | null;
    outdated: boolean;
    published_by: string | null;
    updated_at: string;
  } | null;
};

export type KnowledgeVersion = {
  id: string;
  page_id: string;
  version_no: number;
  base_version_id: string | null;
  status: KnowledgeVersionStatus;
  content_type: KnowledgeFormat;
  markdown_content: string | null;
  bundle_id: string | null;
  html_entry_path: string | null;
  meta_snapshot: Record<string, unknown>;
  change_summary: string;
  preflight: Record<string, unknown>;
  created_by_type: string;
  source_conversation_id: string | null;
  source_run_id: string | null;
  source_message_id: string | null;
  source_import_id: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type KnowledgePageDetail = KnowledgePageSummary & {
  content?: KnowledgeVersion;
  current_version?: KnowledgeVersion;
  pending?: KnowledgeVersion;
};

export type PreflightCheck = { level: "ok" | "warn" | "error"; text: string };
export type PreflightResult = {
  checks: PreflightCheck[];
  errors: number;
  conflict: boolean;
  can_publish: boolean;
};

export type KnowledgePreviewPayload = {
  page: KnowledgePageSummary;
  version: KnowledgeVersion;
  preflight: PreflightResult;
  render: {
    content_type: KnowledgeFormat;
    markdown_content: string | null;
    html_url: string | null;
    bundle_id: string | null;
    html_entry_path: string | null;
  };
};

export type CategorySuggestion = {
  mode: "existing" | "new";
  category_id: string | null;
  category_path: string;
  proposed_name?: string;
  proposed_parent_id?: string | null;
  proposed_parent_name?: string;
  confidence: number;
  reason: string;
  requires_confirmation?: boolean;
};

export type KnowledgeImportCandidate = {
  title: string;
  summary: string;
  format: KnowledgeFormat;
  tags: string[];
  suggested_category_name: string;
  category_suggestion: CategorySuggestion;
  markdown_content: string | null;
  html_entry_path: string | null;
  bundle_id?: string;
  preview_text: string;
};

export type KnowledgeImportBatch = {
  id: string;
  kind: string;
  filename: string | null;
  status: "parsing" | "preview_ready" | "imported" | "failed";
  detected_pages: number;
  target_collection_id: string | null;
  error: string | null;
  bundle_id: string | null;
  candidates: KnowledgeImportCandidate[];
  created_pages: {
    index: number;
    page_id: string;
    version_id: string;
    title: string;
    format: string;
    published?: boolean;
    publish_error?: string | null;
  }[];
  created_at: string;
  updated_at: string;
};

export type KnowledgeTag = { id: string; name: string; normalized_name: string };

export type KnowledgeActionStatus = "pending" | "done" | "failed" | "cancelled" | "superseded";

export type KnowledgeAction = {
  id: string;
  action_type: string;
  summary: string;
  status: KnowledgeActionStatus;
  result: Record<string, unknown>;
  error: string | null;
  created_at: string;
  decided_at: string | null;
  executed_at: string | null;
};

export type PageQuery = {
  status?: KnowledgeStatus | "";
  category_id?: string;
  collection_id?: string;
  tag?: string;
  q?: string;
  limit?: number;
  offset?: number;
};

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") search.set(key, String(value));
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export function fetchKnowledgePages(
  params: PageQuery = {},
  scope: KnowledgeScope = "personal",
): Promise<{ items: KnowledgePageSummary[]; total: number; limit: number; offset: number }> {
  const base = scope === "public" ? "/api/knowledge/public/pages" : "/api/knowledge/pages";
  return request(`${base}${queryString(params as Record<string, string | number | undefined>)}`);
}

export type KnowledgeSearchHit = {
  kind: "chunk" | "metadata";
  chunk_id: string | null;
  page_id: string;
  version_id: string | null;
  title: string;
  category_path: string;
  format: KnowledgeFormat;
  status: KnowledgeStatus;
  heading_path: string;
  section_anchor: string | null;
  snippet: string;
  terms: string[];
  /** 0-100 的展示相关度；未发布的元数据兜底为 null */
  score: number | null;
  score_type: "keyword" | "vector" | "hybrid" | "rerank" | null;
  score_raw: number | null;
  retrieval: "keyword" | "vector" | "hybrid" | "metadata";
  reranked: boolean;
  updated_at: string;
  unpublished: boolean;
  scope: KnowledgeScope;
  readonly: boolean;
};

export type KnowledgeSearchTraceStep = {
  key: string;
  label: string;
  ms: number;
  skipped: boolean;
};

export type KnowledgeSearchStats = {
  query_terms: number;
  lexical_candidates: number;
  vector_candidates: number;
  fused_candidates: number;
  chunk_hits: number;
  metadata_hits: number;
  matched_documents: number;
  text_chars: number;
};

export type KnowledgeSearchTrace = {
  path: "keyword" | "semantic" | "metadata" | "empty" | "all";
  total_ms: number;
  steps: KnowledgeSearchTraceStep[];
  stats: KnowledgeSearchStats;
};

export type KnowledgeSearchResponse = {
  query: string;
  items: KnowledgeSearchHit[];
  total: number;
  mode: "empty" | "hybrid" | "metadata";
  reranked: boolean;
  scope?: KnowledgeSearchScope;
  trace: KnowledgeSearchTrace;
};

export function searchKnowledge(
  q: string,
  opts: { status?: KnowledgeStatus | ""; limit?: number; scope?: KnowledgeSearchScope } = {},
): Promise<KnowledgeSearchResponse> {
  return request(
    `/api/knowledge/search${queryString({
      q,
      status: opts.status || undefined,
      scope: opts.scope && opts.scope !== "personal" ? opts.scope : undefined,
      limit: opts.limit ?? 12,
    })}`,
  );
}

export function fetchKnowledgePage(
  pageId: string,
  scope: KnowledgeScope = "personal",
): Promise<KnowledgePageDetail> {
  const base = scope === "public" ? "/api/knowledge/public/pages" : "/api/knowledge/pages";
  return request(`${base}/${pageId}`);
}

export function createKnowledgePage(body: Record<string, unknown>): Promise<{ page: KnowledgePageSummary; version: KnowledgeVersion }> {
  return request("/api/knowledge/pages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function updateKnowledgePage(pageId: string, body: Record<string, unknown>): Promise<KnowledgePageSummary> {
  return request(`/api/knowledge/pages/${pageId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function deleteKnowledgePage(pageId: string): Promise<{ ok: boolean }> {
  return request(`/api/knowledge/pages/${pageId}`, { method: "DELETE" });
}

export function batchDeleteKnowledgePages(pageIds: string[]): Promise<{ ok: boolean; deleted: string[]; count: number }> {
  return request("/api/knowledge/pages/batch-delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ page_ids: pageIds }),
  });
}

export function createKnowledgeVersion(pageId: string, body: Record<string, unknown>): Promise<{ page: KnowledgePageSummary; version: KnowledgeVersion; preview: KnowledgePreviewPayload }> {
  return request(`/api/knowledge/pages/${pageId}/versions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function publishKnowledgeVersion(pageId: string, versionId: string): Promise<{ page: KnowledgePageSummary; version: KnowledgeVersion; sync_status: string }> {
  return request(`/api/knowledge/pages/${pageId}/versions/${versionId}/publish`, { method: "POST" });
}

export function discardKnowledgeVersion(pageId: string, versionId: string): Promise<{ page: KnowledgePageSummary; version: KnowledgeVersion }> {
  return request(`/api/knowledge/pages/${pageId}/versions/${versionId}/discard`, { method: "POST" });
}

export function rollbackKnowledgeVersion(pageId: string, versionId: string): Promise<{ version: KnowledgeVersion; preview: KnowledgePreviewPayload }> {
  return request(`/api/knowledge/pages/${pageId}/versions/${versionId}/rollback`, { method: "POST" });
}

export function archiveKnowledgePage(pageId: string): Promise<KnowledgePageSummary> {
  return request(`/api/knowledge/pages/${pageId}/archive`, { method: "POST" });
}

export function restoreKnowledgePage(pageId: string): Promise<KnowledgePageSummary> {
  return request(`/api/knowledge/pages/${pageId}/restore`, { method: "POST" });
}

export function fetchKnowledgeVersions(pageId: string): Promise<KnowledgeVersion[]> {
  return request(`/api/knowledge/pages/${pageId}/versions`);
}

export function fetchKnowledgePreview(versionId: string): Promise<KnowledgePreviewPayload> {
  return request(`/api/knowledge/preview/${versionId}`);
}

export function fetchCategories(
  includeArchived = false,
  scope: KnowledgeScope = "personal",
): Promise<KnowledgeCategory[]> {
  if (scope === "public") return request("/api/knowledge/public/categories");
  return request(`/api/knowledge/categories${includeArchived ? "?include_archived=true" : ""}`);
}

export function createCategory(body: { name: string; parent_id?: string | null; description?: string; aliases?: string[] }): Promise<KnowledgeCategory> {
  return request("/api/knowledge/categories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function updateCategory(categoryId: string, body: Record<string, unknown>): Promise<KnowledgeCategory> {
  return request(`/api/knowledge/categories/${categoryId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function reorderKnowledgeCategories(
  parentId: string | null,
  orderedIds: string[],
): Promise<{ ok: boolean }> {
  return request("/api/knowledge/categories/reorder", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ parent_id: parentId, ordered_ids: orderedIds }),
  });
}

export function deleteCategory(categoryId: string): Promise<void> {
  return request(`/api/knowledge/categories/${categoryId}`, { method: "DELETE" });
}

export function mergeCategory(categoryId: string, targetId: string): Promise<{ ok: boolean; moved_pages: number }> {
  return request(`/api/knowledge/categories/${categoryId}/merge`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target_id: targetId }),
  });
}

export function fetchCategorySuggestion(body: { title: string; summary?: string; tags?: string[] }): Promise<CategorySuggestion> {
  return request("/api/knowledge/categories/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function fetchCollections(scope: KnowledgeScope = "personal"): Promise<KnowledgeCollection[]> {
  return request(scope === "public" ? "/api/knowledge/public/collections" : "/api/knowledge/collections");
}

export function createCollection(body: { title: string; description?: string }): Promise<KnowledgeCollection> {
  return request("/api/knowledge/collections", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function updateCollection(collectionId: string, body: Record<string, unknown>): Promise<KnowledgeCollection> {
  return request(`/api/knowledge/collections/${collectionId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function archiveCollection(collectionId: string): Promise<void> {
  return request(`/api/knowledge/collections/${collectionId}`, { method: "DELETE" });
}

export function addPageToCollection(collectionId: string, pageId: string): Promise<void> {
  return request(`/api/knowledge/collections/${collectionId}/pages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ page_id: pageId }),
  });
}

export function removePageFromCollection(collectionId: string, pageId: string): Promise<void> {
  return request(`/api/knowledge/collections/${collectionId}/pages/${pageId}`, { method: "DELETE" });
}

export function fetchTags(scope: KnowledgeScope = "personal"): Promise<KnowledgeTag[]> {
  return request(scope === "public" ? "/api/knowledge/public/tags" : "/api/knowledge/tags");
}

export async function uploadKnowledgeImport(file: File): Promise<KnowledgeImportBatch> {
  const body = new FormData();
  body.append("file", file);
  return request("/api/knowledge/imports", { method: "POST", body });
}

export function fetchKnowledgeImport(batchId: string): Promise<KnowledgeImportBatch> {
  return request(`/api/knowledge/imports/${batchId}`);
}

export function commitKnowledgeImport(batchId: string, body: Record<string, unknown>): Promise<{ import: KnowledgeImportBatch; pages: KnowledgePageDetail[] }> {
  return request(`/api/knowledge/imports/${batchId}/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function confirmKnowledgeAction(actionId: string): Promise<KnowledgeAction> {
  return request(`/api/knowledge/actions/${actionId}/confirm`, { method: "POST" });
}

export function cancelKnowledgeAction(actionId: string): Promise<KnowledgeAction> {
  return request(`/api/knowledge/actions/${actionId}/cancel`, { method: "POST" });
}

export function reviseKnowledgeAction(actionId: string, feedback: string): Promise<KnowledgeAction> {
  return request(`/api/knowledge/actions/${actionId}/revise`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ feedback }),
  });
}

export function fetchKnowledgeAction(actionId: string): Promise<KnowledgeAction> {
  return request(`/api/knowledge/actions/${actionId}`);
}

export function flattenCategories(tree: KnowledgeCategory[]): KnowledgeCategory[] {
  const out: KnowledgeCategory[] = [];
  const walk = (nodes: KnowledgeCategory[]) => {
    nodes.forEach((node) => {
      out.push(node);
      walk(node.children ?? []);
    });
  };
  walk(tree);
  return out;
}

export function categoryLabelPath(categories: KnowledgeCategory[], id: string): string {
  const map = new Map(flattenCategories(categories).map((c) => [c.id, c]));
  const node = map.get(id);
  if (!node) return "";
  const parent = node.parent_id ? map.get(node.parent_id) : null;
  return parent ? `${parent.name} / ${node.name}` : node.name;
}

/** 预览资源缓存令牌：pending 草稿会原地更新同一版本，必须把更新时间与 bundle 纳入 URL。 */
export function knowledgeVersionRevision(
  version: Pick<KnowledgeVersion, "id" | "version_no" | "updated_at" | "bundle_id">,
): string {
  return `${version.id}-${version.version_no}-${version.updated_at || ""}-${version.bundle_id || ""}`;
}

export function previewAssetUrl(versionId: string, entryPath = "index.html"): string {
  const encoded = entryPath.split("/").map(encodeURIComponent).join("/");
  return `/api/knowledge/preview/${versionId}/assets/${encoded}`;
}

export function pageAssetUrl(
  pageId: string,
  entryPath = "index.html",
  scope: KnowledgeScope = "personal",
): string {
  const encoded = entryPath.split("/").map(encodeURIComponent).join("/");
  const base = scope === "public" ? "/api/knowledge/public/pages" : "/api/knowledge/pages";
  return `${base}/${pageId}/assets/${encoded}`;
}

export function knowledgeDownloadUrl(pageId: string, scope: KnowledgeScope = "personal"): string {
  const base = scope === "public" ? "/api/knowledge/public/pages" : "/api/knowledge/pages";
  return `${base}/${pageId}/download`;
}

export type SharedKnowledge = {
  token: string;
  title: string;
  summary: string;
  format: KnowledgeFormat;
  version_no: number;
  category_path: string;
  tags: string[];
  published_at: string | null;
  updated_at: string | null;
  content_type: KnowledgeFormat;
  markdown_content: string | null;
  html_url: string | null;
  download_url: string;
};

export function createKnowledgeShare(
  pageId: string,
  scope: KnowledgeScope = "personal",
): Promise<{ token: string; share_path: string }> {
  const base = scope === "public" ? "/api/knowledge/public/pages" : "/api/knowledge/pages";
  return request(`${base}/${pageId}/share`, { method: "POST" });
}

export function fetchSharedKnowledge(token: string): Promise<SharedKnowledge> {
  return request(`/api/knowledge/share/${encodeURIComponent(token)}`);
}

export type PublicPublishResult = {
  page: KnowledgePageSummary;
  version: KnowledgeVersion;
  sync_status: string;
  updated: boolean;
};

export function publishPublicKnowledgePage(
  sourcePageId: string,
  versionId?: string | null,
): Promise<PublicPublishResult> {
  return request("/api/knowledge/admin/public-pages/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source_page_id: sourcePageId, version_id: versionId || undefined }),
  });
}

export function syncPublicKnowledgePage(publicPageId: string): Promise<PublicPublishResult> {
  return request(`/api/knowledge/admin/public-pages/${publicPageId}/sync`, { method: "POST" });
}

export function unpublishPublicKnowledgePage(publicPageId: string): Promise<{ page: KnowledgePageSummary }> {
  return request(`/api/knowledge/admin/public-pages/${publicPageId}/unpublish`, { method: "POST" });
}


export type KnowledgeEditBatchItem = {
  page_id: string;
  version_id: string;
  title: string;
  format: KnowledgeFormat;
  version_no: number;
  change_summary: string;
  status: KnowledgeVersionStatus;
  page_status?: KnowledgeStatus | string;
  updated_at?: string;
  preflight?: PreflightResult | null;
  warnings?: string[];
};

export type KnowledgeEditBatch = {
  batch_id: string;
  conversation_id: string | null;
  counts: Record<string, number>;
  items: KnowledgeEditBatchItem[];
};

export type KnowledgeEditBatchResult = {
  page_id: string;
  version_id: string;
  status: "published" | "discarded" | "failed" | "needs_confirmation" | "already_processed" | string;
  title?: string;
  error?: string;
  warnings?: string[];
  sync_status?: string;
};

export type KnowledgeEditBatchActionResponse = {
  batch_id: string;
  results: KnowledgeEditBatchResult[];
  counts: Record<string, number>;
};

export function fetchKnowledgeEditBatch(
  batchId: string,
  conversationId?: string | null,
): Promise<KnowledgeEditBatch> {
  const qs = conversationId ? `?conversation_id=${encodeURIComponent(conversationId)}` : "";
  return request(`/api/knowledge/edit-batches/${encodeURIComponent(batchId)}${qs}`);
}

export async function listKnowledgeEditBatches(conversationId: string): Promise<KnowledgeEditBatch[]> {
  const data = await request<{ batches?: KnowledgeEditBatch[] }>(
    `/api/knowledge/edit-batches?conversation_id=${encodeURIComponent(conversationId)}`,
  );
  return data.batches ?? [];
}

export function publishKnowledgeEditBatch(
  batchId: string,
  items: { page_id: string; version_id: string }[],
  confirmWarnings = false,
): Promise<KnowledgeEditBatchActionResponse> {
  return request(`/api/knowledge/edit-batches/${encodeURIComponent(batchId)}/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items, confirm_warnings: confirmWarnings }),
  });
}

export function discardKnowledgeEditBatch(
  batchId: string,
  items: { page_id: string; version_id: string }[],
): Promise<KnowledgeEditBatchActionResponse> {
  return request(`/api/knowledge/edit-batches/${encodeURIComponent(batchId)}/discard`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
  });
}

export const STATUS_LABEL: Record<string, string> = {
  inbox: "收件箱",
  draft: "草稿",
  published: "已发布",
  archived: "已归档",
  pending: "待确认",
  superseded: "已替代",
  discarded: "已放弃",
};
