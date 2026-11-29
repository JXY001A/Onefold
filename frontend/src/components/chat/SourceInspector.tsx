import { useWorkspace, type InspectorTab } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import { Tabs } from "../ui/kit";
import Soon from "../ui/Soon";
import InspectorDocs from "./InspectorDocs";
import InspectorMemory from "./InspectorMemory";
import InspectorTools from "./InspectorTools";

const TABS: { key: InspectorTab; label: string }[] = [
  { key: "sources", label: "来源" },
  { key: "memory", label: "记忆" },
  { key: "tools", label: "工具" },
  { key: "docs", label: "文档" },
];

/** 展开态：来源页签文案为「来源详情」（设计稿），其余沿用短标签 */
const EXPANDED_TABS = TABS.map((t) => (t.key === "sources" ? { ...t, label: "来源详情" } : t));

/** 右侧检查器：320 四列页签 / 440 下划线页签（统一 kit.Tabs，滑动指示器）；来源能力缺失仅克制提示。 */
export default function SourceInspector() {
  const expanded = useWorkspace((s) => s.inspectorExpanded);
  const tab = useWorkspace((s) => s.inspectorTab);
  const messages = useWorkspace((s) => s.messages);
  const setInspectorOpen = useWorkspace((s) => s.setInspectorOpen);
  const setTab = useWorkspace((s) => s.setInspectorTab);
  const toggleExpanded = useWorkspace((s) => s.toggleExpanded);

  const tools = messages.flatMap((m) => m.tools ?? []);

  return (
    <aside className={`flex w-full shrink-0 flex-col border-t border-light-outline-variant bg-light-surface-container-low dark:border-dark-outline-variant dark:bg-dark-surface-container-low lg:h-full lg:border-l lg:border-t-0 ${expanded ? "lg:w-[440px]" : "lg:w-[320px]"}`}>
      {expanded ? (
        <header className="flex items-center justify-between gap-gutter-md border-b border-light-outline-variant px-gutter-md py-2 dark:border-dark-outline-variant">
          <Tabs
            tabs={EXPANDED_TABS}
            active={tab}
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
              active={tab}
              onChange={(key) => setTab(key as InspectorTab)}
              variant="grid"
              borderless
            />
          </div>
          {/* 440 展开入口（设计稿 320 无标题行，保留功能可达） */}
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
        {tab === "sources" && (
          <Soon tip="引用来源对照随后开放" className="block">
            <span className="flex items-center gap-2 py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <Icon name="article" size={16} />
              引用来源对照 · 随后开放
            </span>
          </Soon>
        )}
        {tab === "memory" && <InspectorMemory />}
        {tab === "tools" && <InspectorTools tools={tools} />}
        {tab === "docs" && <InspectorDocs />}
      </div>
    </aside>
  );
}
