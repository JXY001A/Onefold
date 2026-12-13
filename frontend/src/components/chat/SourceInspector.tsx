import type { CSSProperties } from "react";
import type { Citation } from "../../lib/chat";
import { useInspectorWidth } from "../../hooks/useInspectorWidth";
import { useWorkspace, type InspectorTab } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { Tabs } from "../ui/kit";
import CitationPanel from "./CitationPanel";
import InspectorContext from "./context/InspectorContext";
import InspectorDocs from "./InspectorDocs";
import InspectorMemory from "./InspectorMemory";
import InspectorTools from "./InspectorTools";
const TABS: { key: InspectorTab; label: string }[] = [
  { key: "context", label: "上下文洞察" },
  { key: "sources", label: "来源" },
  { key: "memory", label: "记忆" },
  { key: "tools", label: "工具" },
  { key: "docs", label: "文档" },
];

/** 展开态：来源页签文案为「来源详情」（设计稿），其余沿用短标签 */
const EXPANDED_TABS = TABS.map((t) => (t.key === "sources" ? { ...t, label: "来源详情" } : t));
/** 右侧检查器：320 五列页签（含游客）/ 440 下划线页签；上下文按 owner 隔离。 */
export default function SourceInspector({
  selected,
  onPick,
  refreshKey = 0,
}: {
  selected?: Citation | null;
  onPick?: (citation: Citation) => void;
  refreshKey?: number;
}) {
  const expanded = useWorkspace((s) => s.inspectorExpanded);
  const tab = useWorkspace((s) => s.inspectorTab);
  const messages = useWorkspace((s) => s.messages);
  const activeId = useWorkspace((s) => s.activeId);
  const setInspectorOpen = useWorkspace((s) => s.setInspectorOpen);
  const setTab = useWorkspace((s) => s.setInspectorTab);
  const toggleExpanded = useWorkspace((s) => s.toggleExpanded);

  const activeTab: InspectorTab = tab;
  const { width, dragging, onPointerDown, onPointerMove, onPointerUp } =
    useInspectorWidth(expanded);
  const wide = expanded || width >= 480;
  const tools = messages.flatMap((m) => m.tools ?? []);
  const citations = messages.flatMap((m) => m.citations ?? []);
  return (
    <aside
      style={{ "--inspector-width": `${width}px` } as CSSProperties}
      className="relative flex w-full shrink-0 flex-col border-t border-light-outline-variant bg-light-surface-container-low dark:border-dark-outline-variant dark:bg-dark-surface-container-low lg:h-full lg:w-[var(--inspector-width)] lg:border-l lg:border-t-0"
    >
      <div
        role="separator"
        aria-label="拖拽调整检查器宽度"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className={`absolute left-0 top-0 z-20 hidden h-full w-1 cursor-col-resize touch-none lg:block ${
          dragging ? "bg-light-primary dark:bg-dark-primary" : "hover:bg-light-outline-variant dark:hover:bg-dark-outline-variant"
        }`}
      />
      {wide ? (
        <header className="flex items-center justify-between gap-gutter-md border-b border-light-outline-variant px-gutter-md py-2 dark:border-dark-outline-variant">
          <Tabs
            tabs={EXPANDED_TABS}
            active={activeTab}
            onChange={(key) => setTab(key as InspectorTab)}
            variant="underline"
            borderless
            className="flex-1"
          />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setInspectorOpen(false)}
            aria-label="关闭检查器"
            title="关闭检查器"
            className="text-light-outline dark:text-dark-outline"
          >
            <Icon name="close" size={16} />
          </Button>
        </header>
      ) : (
        <div className="flex items-center border-b border-light-outline-variant pr-1 dark:border-dark-outline-variant">
          <div className="flex-1 px-2">
            <Tabs
              tabs={TABS}
              active={activeTab}
              onChange={(key) => setTab(key as InspectorTab)}
              variant="grid"
              borderless
            />
          </div>
          {/* 宽屏拖拽后仍可一键展开 */}
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleExpanded}
            aria-label="展开检查器"
            title="展开检查器"
            className="text-light-outline dark:text-dark-outline"
          >
            <Icon name="open_in_full" size={16} />
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-gutter-md">
        {activeTab === "sources" && (
          <CitationPanel citations={citations} selected={selected} onPick={onPick} />
        )}
        {activeTab === "memory" && <InspectorMemory />}
        {activeTab === "tools" && <InspectorTools tools={tools} />}
        {activeTab === "docs" && <InspectorDocs />}
        {activeTab === "context" && (
          <InspectorContext conversationId={activeId} refreshKey={refreshKey} />
        )}
      </div>
    </aside>
  );
}
