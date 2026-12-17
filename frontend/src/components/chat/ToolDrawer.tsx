import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import type { ToolRun } from "../../lib/chat";
import type { ToolData, ToolItem } from "../../lib/tools";
import { clip, toolKind, toolLabel, toolTarget } from "../../lib/tools";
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

/** 单条工具：后端 display.kind 决定渲染方式，未知工具走通用文本卡片。 */
function Group({ tool }: { tool: ToolRun }) {
  const data = tool.data;
  const kind = toolKind(tool.name, data);
  const target = clip(toolTarget(tool.args, data), 40);
  const hasDetailedBody =
    (kind === "web_fetch" && Boolean(data?.url)) ||
    (["web_search", "knowledge_search", "file_list"].includes(kind) && (data?.items?.length ?? 0) > 0) ||
    (["code", "skill_script"].includes(kind) && Boolean(data?.stdout || data?.stderr));

  return (
    <section>
      <div className="mb-2 flex items-baseline gap-1.5 font-label text-label-sm">
        <span className="shrink-0 font-medium text-light-on-surface dark:text-dark-on-surface">{toolLabel(tool.name, data)}</span>
        {target && <span className="min-w-0 truncate text-light-outline dark:text-dark-outline">「{target}」</span>}
        {tool.status === "error" && <span className="shrink-0 text-light-warning-strong dark:text-dark-warning">{tool.summary || "未成功"}</span>}
      </div>

      {hasDetailedBody && <ResultBody tool={tool} data={data} kind={kind} />}
      {!hasDetailedBody && <ResultBody tool={tool} data={data} kind={kind} />}
    </section>
  );
}

/** 右侧抽屉：按工具种类展示结果（网页/知识库/文件/代码/安装/产物）。 */
export default function ToolDrawer({ tools, onClose }: { tools: ToolRun[]; onClose: () => void }) {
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
            <Dialog.Close asChild>
              <button type="button" aria-label="关闭" className="rounded p-1 text-light-on-surface-variant hover:bg-light-surface-container-high dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high">
                <Icon name="close" size={18} />
              </button>
            </Dialog.Close>
          </header>
          <div className="flex-1 space-y-5 overflow-y-auto px-gutter-md py-gutter-md">
            {tools.map((t) => (
              <Group key={t.id} tool={t} />
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
