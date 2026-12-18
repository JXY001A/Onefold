import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, type ReactNode } from "react";
import type { ToolRun } from "../../lib/chat";
import type { ToolData, ToolItem } from "../../lib/tools";
import { clip, toolKind, toolLabel, toolTarget } from "../../lib/tools";
import CopyButton from "../common/CopyButton";
import Icon from "../ui/Icon";

const CARD =
  "block rounded border border-light-outline-variant p-3 transition-colors duration-state-change hover:border-light-outline hover:bg-light-surface-container dark:border-dark-outline-variant dark:hover:border-dark-outline dark:hover:bg-dark-surface-container";

function ItemShell({ href, children }: { href?: string; children: ReactNode }) {
  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={CARD}>
        {children}
      </a>
    );
  }
  return <div className={CARD}>{children}</div>;
}

function WebItemCard({ item }: { item: ToolItem }) {
  return (
    <ItemShell href={item.url || undefined}>
      <div className="flex items-center gap-1.5 font-label text-label-sm text-light-outline dark:text-dark-outline">
        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-light-surface-container-high text-[10px] text-light-on-surface-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface-variant">
          {(item.site || "网").slice(0, 1)}
        </span>
        <span className="truncate">{item.site || "来源"}</span>
        {item.date && <span className="shrink-0">· {item.date}</span>}
      </div>
      <div className="mt-1 font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">{item.title || item.name}</div>
      {item.snippet && <p className="mt-1 line-clamp-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{item.snippet}</p>}
    </ItemShell>
  );
}

function ResultBody({ tool, data, kind }: { tool: ToolRun; data?: ToolData; kind: string }) {
  const items = data?.items ?? [];
  if (kind === "web_fetch" && data?.url) {
    return (
      <ItemShell href={data.url}>
        <div className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">{data.title || data.url}</div>
        <div className="mt-1 truncate font-mono text-mono-sm text-light-outline dark:text-dark-outline">
          {data.url} · {data.chars ?? 0} 字
        </div>
        {data.snippet && <p className="mt-2 line-clamp-2 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{data.snippet}</p>}
      </ItemShell>
    );
  }

  if ((kind === "web_search" || kind === "knowledge_search") && items.length > 0) {
    return (
      <>
        {items.map((it, i) => (
          <div key={it.url || `${i}-${it.title || it.name}`} className="mt-2 first:mt-0">
            <WebItemCard item={it} />
          </div>
        ))}
      </>
    );
  }

  if (kind === "file_list" && items.length > 0) {
    return (
      <div className="flex flex-col gap-1 rounded border border-light-outline-variant p-2 dark:border-dark-outline-variant">
        {items.map((it, i) => (
          <div key={`${i}-${it.name || it.title}`} className="flex items-center justify-between gap-2 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="min-w-0 truncate">{it.name || it.title}{it.kind === "dir" ? "/" : ""}</span>
            {it.size != null && <span className="shrink-0 text-light-outline dark:text-dark-outline">{it.size} B</span>}
          </div>
        ))}
      </div>
    );
  }

  if (kind === "code" || kind === "skill_script") {
    const output = [data?.stdout, data?.stderr].filter(Boolean).join("\n").trim();
    if (output) {
      return (
        <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded border border-light-outline-variant bg-light-surface p-2 font-mono text-mono-sm text-light-on-surface dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-on-surface">
          {output}
        </pre>
      );
    }
  }

  return (
    <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">
      {tool.status === "running" ? "执行中…" : tool.summary || "没有可展示的结果"}
    </p>
  );
}

/** 把工具参数尽量格式化成可读 JSON，非法内容原样展示。 */
function prettyArgs(raw?: string): string {
  if (!raw) return "";
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

/** 复制排查用的完整调用结构：工具名、参数原文与结构化结果。 */
function toolCallPayload(tool: ToolRun): Record<string, unknown> {
  let args: unknown = tool.args ?? null;
  if (tool.args) {
    try {
      args = JSON.parse(tool.args);
    } catch {
      args = tool.args;
    }
  }
  return {
    id: tool.id,
    name: tool.name,
    status: tool.status,
    summary: tool.summary ?? null,
    arguments: args,
    result: tool.data ?? null,
  };
}

function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return String(value ?? "");
  }
}

function resultCopyText(tool: ToolRun): string {
  if (tool.data !== undefined && tool.data !== null) return prettyJson(tool.data);
  return tool.summary || "";
}

/** 单条工具：后端 display.kind 决定渲染方式，未知工具走通用文本卡片。 */
function Group({
  tool,
  active,
  sectionRef,
}: {
  tool: ToolRun;
  active: boolean;
  sectionRef: (el: HTMLElement | null) => void;
}) {
  const data = tool.data;
  const kind = toolKind(tool.name, data);
  const target = clip(toolTarget(tool.args, data), 40);
  const argsText = prettyArgs(tool.args);
  const hasDetailedBody =
    (kind === "web_fetch" && Boolean(data?.url)) ||
    (["web_search", "knowledge_search", "file_list"].includes(kind) && (data?.items?.length ?? 0) > 0) ||
    (["code", "skill_script"].includes(kind) && Boolean(data?.stdout || data?.stderr));

  return (
    <section
      ref={sectionRef}
      className={`scroll-mt-4 rounded-md transition-colors ${
        active
          ? "-mx-2.5 border border-light-primary/45 bg-light-primary-container/25 p-2.5 shadow-sm dark:border-dark-primary/45 dark:bg-dark-primary-container/25"
          : ""
      }`}
    >
      <div className="mb-2 flex items-start gap-1.5 font-label text-label-sm">
        <span className="shrink-0 pt-0.5 font-medium text-light-on-surface dark:text-dark-on-surface">{toolLabel(tool.name, data)}</span>
        {target && <span className="min-w-0 flex-1 truncate pt-0.5 text-light-outline dark:text-dark-outline">「{target}」</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {active && <span className="rounded-sm bg-light-primary px-1.5 py-0.5 font-label text-label-xs text-light-on-primary dark:bg-dark-primary dark:text-dark-on-primary">当前调用</span>}
          {tool.status === "error" && <span className="font-label text-label-sm text-light-warning-strong dark:text-dark-warning">{tool.summary || "未成功"}</span>}
          <CopyButton
            text={prettyJson(toolCallPayload(tool))}
            label="复制完整调用明细"
            className="-my-1"
          />
        </span>
      </div>

      {(argsText || tool.summary || data) && (
        <details
          open={active}
          className="mb-2 rounded border border-light-outline-variant bg-light-surface-container-low/60 dark:border-dark-outline-variant dark:bg-dark-surface-container-low/60"
        >
          <summary className="cursor-pointer select-none px-2 py-1.5 font-label text-label-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            调用明细
          </summary>
          <div className="flex flex-col gap-2 border-t border-light-outline-variant px-2 py-2 dark:border-dark-outline-variant">
            {argsText && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">调用参数</span>
                  <CopyButton text={argsText} label="复制调用参数" className="-my-1" />
                </div>
                <pre className="max-h-[32vh] overflow-auto whitespace-pre-wrap break-words rounded bg-light-surface p-2 font-mono text-mono-sm text-light-on-surface dark:bg-dark-surface dark:text-dark-on-surface">
                  {argsText}
                </pre>
              </div>
            )}
            {(tool.summary || data) && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">结果明细</span>
                  <CopyButton text={resultCopyText(tool)} label="复制调用结果" className="-my-1" />
                </div>
                {tool.summary && (
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{tool.summary}</p>
                )}
              </div>
            )}
          </div>
        </details>
      )}

      <ResultBody tool={tool} data={data} kind={kind} />
    </section>
  );
}

/** 右侧抽屉：按工具种类展示结果（网页/知识库/文件/代码/安装/产物）。 */
export default function ToolDrawer({
  tools,
  activeToolId = null,
  onClose,
}: {
  tools: ToolRun[];
  activeToolId?: string | null;
  onClose: () => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  // 从执行卡点击某条工具时，等抽屉布局与焦点稳定后直接设置滚动位置，避免首帧定位失效
  useEffect(() => {
    if (!activeToolId) return;
    const scrollToActive = () => {
      const list = listRef.current;
      const target = sectionRefs.current[activeToolId];
      if (!list || !target) return;
      const listTop = list.getBoundingClientRect().top;
      const targetTop = target.getBoundingClientRect().top;
      list.scrollTop = Math.max(0, targetTop - listTop + list.scrollTop - 12);
    };
    scrollToActive();
    const timer = window.setTimeout(scrollToActive, 80);
    return () => window.clearTimeout(timer);
  }, [activeToolId, tools.length]);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-overlay-in" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-light-outline-variant bg-light-surface shadow-2xl focus:outline-none data-[state=open]:animate-drawer-in dark:border-dark-outline-variant dark:bg-dark-surface"
        >
          <header className="flex items-center justify-between border-b border-light-outline-variant px-gutter-md py-gutter-sm dark:border-dark-outline-variant">
            <Dialog.Title className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              工具详情
            </Dialog.Title>
            <div className="flex items-center gap-1">
              <CopyButton
                text={prettyJson(tools.map(toolCallPayload))}
                label="复制全部工具调用明细"
              />
              <Dialog.Close asChild>
              <button type="button" aria-label="关闭" className="rounded p-1 text-light-on-surface-variant hover:bg-light-surface-container-high dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high">
                <Icon name="close" size={18} />
              </button>
              </Dialog.Close>
            </div>
          </header>
          <div ref={listRef} className="relative min-h-0 flex-1 space-y-5 overflow-y-auto px-gutter-md py-gutter-md">
            {tools.map((t) => (
              <Group
                key={t.id}
                tool={t}
                active={t.id === activeToolId}
                sectionRef={(el) => {
                  sectionRefs.current[t.id] = el;
                }}
              />
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
