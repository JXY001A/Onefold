import { useEffect, useMemo, useState } from "react";
import type { FileRef, PreviewKind } from "../../lib/files";
import { fileIcon, fileKind, fileSize, previewKindLabel } from "../../lib/files";
import MarkdownContent from "../common/MarkdownContent";
import Button from "../ui/button";
import Icon from "../ui/Icon";

const TEXT_LIMIT = 1024 * 1024;

/** 右侧文件预览：按文件 kind 选择渲染器，完整预览只在右侧 tab 内进行。 */
export default function InspectorFilePreview({ file }: { file: FileRef }) {
  const kind = useMemo<PreviewKind>(() => fileKind(file), [file]);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (kind !== "markdown" && kind !== "code" && kind !== "text") return;
    const controller = new AbortController();
    setText(null);
    setError(null);
    fetch(file.preview_url, { credentials: "include", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`预览失败（${res.status}）`);
        return res.text();
      })
      .then((body) => setText(body.slice(0, TEXT_LIMIT)))
      .catch((e: Error) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [file.preview_url, kind, refreshKey]);

  const renderer = (() => {
    if (kind === "pdf") {
      return (
        <iframe
          key={`${file.id}-${refreshKey}`}
          title={file.name}
          src={file.preview_url}
          className="h-full min-h-[420px] w-full border-0"
        />
      );
    }
    if (kind === "html") {
      return (
        <iframe
          key={`${file.id}-${refreshKey}`}
          title={file.name}
          src={file.preview_url}
          sandbox="allow-scripts"
          className="h-full min-h-[420px] w-full border-0 bg-white"
        />
      );
    }
    if (kind === "image") {
      return (
        <div className="flex min-h-full items-center justify-center p-gutter-md">
          <img
            key={`${file.id}-${refreshKey}`}
            src={file.preview_url}
            alt={file.name}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      );
    }
    if (kind === "markdown" || kind === "code" || kind === "text") {
      return (
        <div className="p-gutter-md">
          {error && <p className="font-label text-label-sm text-light-error dark:text-dark-error">{error}</p>}
          {!error && text === null && (
            <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">加载中…</p>
          )}
          {!error && text !== null && kind === "markdown" && (
            <div className="prose-onefold text-body-md text-light-on-surface dark:text-dark-on-surface">
              <MarkdownContent content={text} />
            </div>
          )}
          {!error && text !== null && kind !== "markdown" && (
            <pre className="whitespace-pre-wrap break-words font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">
              {text || "空文件"}
            </pre>
          )}
        </div>
      );
    }
    return (
      <div className="flex min-h-full flex-col items-center justify-center gap-gutter-sm p-gutter-lg text-center">
        <Icon name={fileIcon(file.mime)} size={40} className="text-light-outline dark:text-dark-outline" />
        <p className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          该格式暂不支持在线预览
        </p>
        <a
          href={file.download_url}
          download={file.name}
          className="font-label text-label-sm text-light-primary underline underline-offset-2 dark:text-dark-primary"
        >
          下载文件
        </a>
      </div>
    );
  })();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1.5 border-b border-light-outline-variant px-gutter-md py-2 dark:border-dark-outline-variant">
        <Icon name={fileIcon(file.mime)} size={16} className="shrink-0 text-light-primary dark:text-dark-primary" />
        <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
          {file.name}
        </span>
        <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
          {previewKindLabel(file)} · {fileSize(file.size)}
        </span>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setRefreshKey((value) => value + 1)}
          aria-label="刷新预览"
          title="刷新预览"
          className="shrink-0 text-light-outline dark:text-dark-outline"
        >
          <Icon name="refresh" size={15} />
        </Button>
        <a
          href={file.download_url}
          download={file.name}
          className="shrink-0 rounded-sm px-2 py-0.5 font-label text-label-sm text-light-primary underline-offset-2 hover:underline dark:text-dark-primary"
        >
          下载
        </a>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-light-surface dark:bg-dark-surface">
        {renderer}
      </div>
    </div>
  );
}
