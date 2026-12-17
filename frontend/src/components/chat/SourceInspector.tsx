import type { CSSProperties } from "react";
import { fileIcon } from "../../lib/files";
import { useInspectorWidth } from "../../hooks/useInspectorWidth";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import InspectorResizeHandle from "./InspectorResizeHandle";
import InspectorContext from "./context/InspectorContext";
import InspectorFilePreview from "./InspectorFilePreview";
import InspectorKnowledgePreview from "../knowledge/InspectorKnowledgePreview";

/** 右侧检查器：固定「上下文洞察」+ 按需打开的文件预览 tab。 */
type Props = {
  refreshKey?: number;
  onJumpTurn?: (target: { runId?: string; turnNo?: number }) => void;
};

export default function SourceInspector({ refreshKey = 0, onJumpTurn }: Props) {
  const expanded = useWorkspace((s) => s.inspectorExpanded);
  const activeId = useWorkspace((s) => s.activeId);
  const setInspectorOpen = useWorkspace((s) => s.setInspectorOpen);
  const toggleExpanded = useWorkspace((s) => s.toggleExpanded);
  const files = useWorkspace((s) => s.inspectorFiles);
  const activeFileId = useWorkspace((s) => s.activeFileId);
  const setActiveFile = useWorkspace((s) => s.setActiveFile);
  const closeFile = useWorkspace((s) => s.closeFile);
  const knowledgeTabs = useWorkspace((s) => s.inspectorKnowledge);
  const activeKnowledgeId = useWorkspace((s) => s.activeKnowledgeId);
  const setActiveKnowledge = useWorkspace((s) => s.setActiveKnowledge);
  const closeKnowledgePreview = useWorkspace((s) => s.closeKnowledgePreview);

  const activeFile = files.find((f) => f.id === activeFileId) ?? null;
  const activeKnowledge = knowledgeTabs.find((item) => item.versionId === activeKnowledgeId) ?? null;
  const contextActive = !activeFile && !activeKnowledge;
  const { width, dragging, onPointerDown, onPointerMove, onPointerUp, reset, resizeBy } =
    useInspectorWidth(expanded);
  const wide = expanded || width >= 480;

  return (
    <aside
      style={{ "--inspector-width": `${width}px` } as CSSProperties}
      className={`relative flex w-full shrink-0 flex-col border-t border-light-outline-variant bg-light-surface-container-low animate-drawer-in dark:border-dark-outline-variant dark:bg-dark-surface-container-low lg:h-full lg:w-[var(--inspector-width)] lg:border-l lg:border-t-0 ${
        dragging ? "" : "transition-[width] duration-200 ease-out motion-reduce:transition-none"
      }`}
    >
      <InspectorResizeHandle
        width={width}
        dragging={dragging}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onReset={reset}
        onResizeBy={resizeBy}
      />
      <header className="flex shrink-0 items-stretch border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveFile(null)}
            className={`shrink-0 border-b-2 border-r border-light-outline-variant px-3 py-2 font-label text-label-md transition-colors dark:border-dark-outline-variant ${
              contextActive
                ? "border-b-light-primary text-light-on-surface dark:border-b-dark-primary dark:text-dark-on-surface"
                : "border-b-transparent text-light-on-surface-variant hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:text-dark-on-surface"
            }`}
          >
            上下文洞察
          </button>
          {knowledgeTabs.map((tab) => {
            const active = tab.versionId === activeKnowledgeId;
            return (
              <div
                key={`knowledge-${tab.versionId}`}
                className={`flex shrink-0 items-center border-b-2 border-r border-light-outline-variant dark:border-dark-outline-variant ${
                  active
                    ? "border-b-light-primary bg-light-surface text-light-on-surface dark:border-b-dark-primary dark:bg-dark-surface dark:text-dark-on-surface"
                    : "border-b-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveKnowledge(tab.versionId)}
                  className="flex min-w-0 items-center gap-1 py-1.5 pl-2 pr-1 font-label text-label-sm hover:text-light-on-surface dark:hover:text-dark-on-surface"
                >
                  <Icon name="auto_stories" size={14} className="shrink-0" />
                  <span className="max-w-[140px] truncate">{tab.title}</span>
                </button>
                <button
                  type="button"
                  onClick={() => closeKnowledgePreview(tab.versionId)}
                  aria-label={`关闭 ${tab.title}`}
                  className="mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            );
          })}
          {files.map((file) => {
            const active = file.id === activeFileId;
            return (
              <div
                key={file.id}
                className={`flex shrink-0 items-center border-b-2 border-r border-light-outline-variant dark:border-dark-outline-variant ${
                  active
                    ? "border-b-light-primary bg-light-surface text-light-on-surface dark:border-b-dark-primary dark:bg-dark-surface dark:text-dark-on-surface"
                    : "border-b-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveFile(file.id)}
                  className="flex min-w-0 items-center gap-1 py-1.5 pl-2 pr-1 font-label text-label-sm hover:text-light-on-surface dark:hover:text-dark-on-surface"
                >
                  <Icon name={fileIcon(file.mime)} size={14} className="shrink-0" />
                  <span className="max-w-[140px] truncate">{file.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => closeFile(file.id)}
                  aria-label={`关闭 ${file.name}`}
                  className="mr-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high hover:text-light-on-surface dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-on-surface"
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
            );
          })}
        </div>
        {wide ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setInspectorOpen(false)}
            aria-label="关闭检查器"
            title="关闭检查器"
            className="mx-1 shrink-0 self-center text-light-outline dark:text-dark-outline"
          >
            <Icon name="close" size={16} />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleExpanded}
            aria-label="展开检查器"
            title="展开检查器"
            className="mx-1 shrink-0 self-center text-light-outline dark:text-dark-outline"
          >
            <Icon name="open_in_full" size={16} />
          </Button>
        )}
      </header>
      {/* 上下文洞察常驻挂载，只做显隐切换，避免切 tab 时丢失状态并重新请求快照 */}
      <div className={activeFile || activeKnowledge ? "hidden" : "min-h-0 flex-1 overflow-y-auto p-gutter-md"}>
        <InspectorContext conversationId={activeId} refreshKey={refreshKey} onJumpTurn={onJumpTurn} />
      </div>
      {activeFile && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <InspectorFilePreview file={activeFile} />
        </div>
      )}
      {activeKnowledge && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <InspectorKnowledgePreview
            versionId={activeKnowledge.versionId}
            onClose={() => closeKnowledgePreview(activeKnowledge.versionId)}
          />
        </div>
      )}
    </aside>
  );
}
