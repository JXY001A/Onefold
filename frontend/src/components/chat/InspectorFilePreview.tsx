import { useEffect, useMemo, useState } from "react";
import type { FileRef, PreviewKind } from "../../lib/files";
import { fileIcon, fileKind, fileSize, previewKindLabel } from "../../lib/files";
import MarkdownContent from "../common/MarkdownContent";
import Button from "../ui/button";
import { FullscreenButton, FullscreenExitButton, fullscreenPanelClass, usePanelFullscreen } from "../ui/fullscreen";
import Icon from "../ui/Icon";
import { PreviewError, PreviewLoading } from "./PreviewNotice";

const TEXT_LIMIT = 1024 * 1024;

function previewFailure(status: number): string {
  if (status === 401) return "登录已失效，请重新登录后再预览";
  if (status === 403) return "没有权限查看该文件";
  if (status === 404) return "文件不存在或已被清理";
  return `预览失败（${status}）`;
}

/** 右侧文件预览：按文件 kind 选择渲染器，完整预览只在右侧 tab 内进行。 */
export default function InspectorFilePreview({ file }: { file: FileRef }) {
  const kind = useMemo<PreviewKind>(() => fileKind(file), [file]);
  const { fullscreen, toggle: toggleFullscreen, exit: exitFullscreen } = usePanelFullscreen();
  const isText = kind === "markdown" || kind === "code" || kind === "text";
  const [text, setText] = useState<string | null>(null);
  const [status, setStatus] = useState<"checking" | "ready" | "error">("checking");
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  // 同一路径文件可能被原地覆盖：用打开序号 + 手动刷新序号生成新的预览 URL，避免 iframe/图片命中旧缓存
  const revision = `${file.nonce ?? 0}-${refreshKey}`;
  const previewUrl = useMemo(() => {
    const sep = file.preview_url.includes("?") ? "&" : "?";
    return `${file.preview_url}${sep}_v=${revision}`;
  }, [file.preview_url, revision]);

  useEffect(() => {
    if (kind === "other") {
      setStatus("ready");
      setError(null);
      setAuthExpired(false);
      return;
    }
    const controller = new AbortController();
    setStatus("checking");
    setError(null);
    setAuthExpired(false);
    if (isText) setText(null);
    const fail = (code: number) => {
      setError(previewFailure(code));
      setAuthExpired(code === 401);
      setStatus("error");
    };
    if (isText) {
      fetch(previewUrl, {
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) {
            fail(res.status);
            return null;
          }
          return res.text();
        })
        .then((body) => {
          if (body === null) return;
          setText(body.slice(0, TEXT_LIMIT));
          setStatus("ready");
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError") {
            setError(e.message);
            setStatus("error");
          }
        });
    } else {
      // 先 HEAD 探活，避免 401/404 的 JSON 被 iframe 当成普通页面渲染
      fetch(previewUrl, {
        method: "HEAD",
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      })
        .then((res) => {
          if (!res.ok) {
            fail(res.status);
            return;
          }
          setStatus("ready");
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError") {
            setError(e.message);
            setStatus("error");
          }
        });
    }
    return () => controller.abort();
  }, [previewUrl, kind, isText]);

  const renderer = (() => {
    if (kind === "other") {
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
    }
    if (status === "checking") return <PreviewLoading />;
    if (status === "error") return <PreviewError message={error} authExpired={authExpired} />;
    if (kind === "pdf") {
      return (
        <iframe
          key={revision}
          title={file.name}
          src={previewUrl}
          className="h-full min-h-[420px] w-full border-0"
        />
      );
    }
    if (kind === "html") {
      return (
        <iframe
          key={revision}
          title={file.name}
          src={previewUrl}
          sandbox="allow-scripts"
          className="h-full min-h-[420px] w-full border-0 bg-white"
        />
      );
    }
    if (kind === "image") {
      return (
        <div className="flex min-h-full items-center justify-center p-gutter-md">
          <img
            key={revision}
            src={previewUrl}
            alt={file.name}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      );
    }
    if (kind === "markdown") {
      return (
        <div className="p-gutter-md">
          <div className="prose-onefold text-body-md text-light-on-surface dark:text-dark-on-surface">
            <MarkdownContent content={text ?? ""} />
          </div>
        </div>
      );
    }
    return (
      <div className="p-gutter-md">
        <pre className="whitespace-pre-wrap break-words font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">
          {text || "空文件"}
        </pre>
      </div>
    );
  })();

  return (
    <div className={fullscreenPanelClass(fullscreen, "flex h-full min-h-0 flex-col")}>
      {fullscreen && <FullscreenExitButton onExit={exitFullscreen} />}
      {!fullscreen && (
      <div className="flex items-center gap-1.5 border-b border-light-outline-variant px-gutter-md py-2 dark:border-dark-outline-variant">
        <Icon name={fileIcon(file.mime)} size={16} className="shrink-0 text-light-primary dark:text-dark-primary" />
        <span className="min-w-0 flex-1 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
          {file.name}
        </span>
        <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">
          {previewKindLabel(file)} · {fileSize(file.size)}
        </span>
        {kind !== "other" && <FullscreenButton fullscreen={fullscreen} onToggle={toggleFullscreen} />}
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
      )}
      <div className="min-h-0 flex-1 overflow-auto bg-light-surface dark:bg-dark-surface">
        {renderer}
      </div>
    </div>
  );
}
