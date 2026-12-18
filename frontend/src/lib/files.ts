/** 统一文件引用：消息内文件组件与右侧预览 tab 共用。 */

export type PreviewKind = "image" | "pdf" | "html" | "markdown" | "code" | "text" | "other";

export type FileRef = {
  id: string;
  source?: "workspace" | "artifact" | "document" | "skill" | "attachment";
  conversation_id?: string;
  path?: string;
  name: string;
  mime: string;
  size: number;
  preview_kind?: PreviewKind;
  preview_url: string;
  download_url: string;
  capabilities?: string[];
  op?: "created" | "modified" | "read";
  tool_call_id?: string;
  tool_name?: string;
  /** 前端打开/刷新预览时递增，用于同一路径文件被覆盖后的 iframe 与请求刷新 */
  nonce?: number;
};

export function fileExt(name: string): string {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
}

const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  htm: "text/html",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  py: "text/x-python",
  js: "text/javascript",
  ts: "text/typescript",
};

export function mimeForName(name: string, mime?: string | null): string {
  if (mime && mime !== "application/octet-stream") return mime;
  return EXT_MIME[fileExt(name)] ?? "application/octet-stream";
}

export function previewKindFor(
  name: string,
  mime?: string | null,
  given?: string | null,
): PreviewKind {
  if (given && ["image", "pdf", "html", "markdown", "code", "text", "other"].includes(given)) {
    return given as PreviewKind;
  }
  const ext = fileExt(name);
  const type = (mime || "").toLowerCase();
  if (ext === "pdf" || type === "application/pdf") return "pdf";
  if (["html", "htm"].includes(ext) || type === "text/html") return "html";
  if (["md", "markdown"].includes(ext) || type === "text/markdown") return "markdown";
  if (
    ["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg"].includes(ext) ||
    type.startsWith("image/")
  ) {
    return "image";
  }
  if (
    [
      "py", "js", "jsx", "ts", "tsx", "json", "yaml", "yml", "sh", "bash",
      "css", "scss", "less", "sql", "java", "go", "rs", "c", "cpp", "h",
      "hpp", "rb", "php", "vue", "svelte", "toml", "ini", "xml", "dockerfile",
      "mjs", "cjs",
    ].includes(ext) ||
    ["application/json", "application/javascript", "text/javascript", "text/css"].includes(type)
  ) {
    return "code";
  }
  if (["txt", "log", "csv", "tsv", "conf", "env"].includes(ext) || type.startsWith("text/")) {
    return "text";
  }
  return "other";
}

export function fileKind(file: Pick<FileRef, "name" | "mime" | "preview_kind">): PreviewKind {
  return previewKindFor(file.name, file.mime, file.preview_kind);
}

export function normalizeFileRef(raw: Partial<FileRef> & Pick<FileRef, "id" | "name" | "preview_url" | "download_url">): FileRef {
  const mime = mimeForName(raw.name, raw.mime);
  const source =
    raw.source ??
    (raw.id.startsWith("attachment:")
      ? "attachment"
      : raw.path?.startsWith("/workspace/") || raw.id.startsWith("workspace:")
        ? "workspace"
        : "artifact");
  return {
    ...raw,
    id: raw.id,
    source,
    name: raw.name,
    mime,
    size: raw.size ?? 0,
    preview_kind: previewKindFor(raw.name, mime, raw.preview_kind),
    preview_url: raw.preview_url,
    download_url: raw.download_url,
    capabilities: raw.capabilities ?? ["preview", "download"],
  };
}

export function fileIcon(mime: string): string {
  if (mime === "application/pdf") return "picture_as_pdf";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("text/") || mime === "application/json") return "description";
  return "draft";
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function isPreviewable(file: FileRef): boolean {
  return fileKind(file) !== "other";
}

export function previewKindLabel(file: FileRef): string {
  const labels: Record<PreviewKind, string> = {
    image: "图片",
    pdf: "PDF",
    html: "HTML",
    markdown: "Markdown",
    code: "代码",
    text: "文本",
    other: "文件",
  };
  return labels[fileKind(file)];
}
