import { memo, useMemo, useState } from "react";
import type { RunActivity as RunActivityState } from "../../lib/activity";
import type { ChatMessage } from "../../lib/chat";
import { validateChartSpec, referencedChartIds, type ChartSpec } from "../../lib/chartSpec";
import MarkdownContent from "../common/MarkdownContent";
import StreamingMarkdown from "../common/StreamingMarkdown";
import CitationBadges from "./CitationBadges";
import AgentEditCard from "../knowledge/AgentEditCard";
import KnowledgeActionCard from "../knowledge/KnowledgeActionCard";
import KnowledgeEditBatchCard from "../knowledge/KnowledgeEditBatchCard";
import ChartErrorCard, { type ChartFailure } from "../common/ChartErrorCard";
import EChartsDiagram from "../common/EChartsDiagram";
import ErrorBoundary from "../common/ErrorBoundary";
import MessageFileCard from "./MessageFileCard";
import MessageFileGroup from "./MessageFileGroup";
import RetrievalStatus from "./RetrievalStatus";
import ToolDrawer from "./ToolDrawer";
import UserBubble from "./UserBubble";

type Props = {
  message: ChatMessage;
  /** 专注态：问题显示为上下文行，不显示提问卡 */
  focus?: boolean;
  /** 检查器展开态：画布不显示提问卡 */
  expanded?: boolean;
  /** 当前轮是否仍在流式生成；停止后不再显示光标 */
  showCaret?: boolean;
  /** 当前轮的实时活动状态（仅最后一条助手消息使用） */
  activity?: RunActivityState | null;
  running?: boolean;
};

/** 单条消息：提问卡 / 专注问题行；助手报告按设计稿编辑式排版（无核心结论标记则不套竖线）。 */
function MessageItem({ message, focus = false, expanded = false, showCaret = false, activity = null, running = false }: Props) {
  const [open, setOpen] = useState(false);
  const [activeToolId, setActiveToolId] = useState<string | null>(null);
  const openToolDetails = (toolId?: string) => {
    setActiveToolId(toolId ?? null);
    setOpen(true);
  };
  const closeToolDetails = () => {
    setOpen(false);
    setActiveToolId(null);
  };
  const tools = (message.tools ?? []).filter((tool) => tool.name !== "todo_write");
  const citations = message.citations ?? [];
  const parts = useMemo(() => message.parts ?? [], [message.parts]);
  const files = useMemo(
    () => parts.flatMap((part) => (part.type === "file" ? [part.file] : [])),
    [parts],
  );
  // 交互组件只在本轮输出完成后出现：流式过程中隐藏，避免按钮提前可点、布局跳动
  const interactiveReady = !running && !showCaret;
  const actionCards = tools
    .filter((tool) => tool.status === "ok" && tool.data?.kind === "knowledge_confirmation" && tool.data.action_id)
    .filter((tool, index, list) => list.findIndex((item) => item.data?.action_id === tool.data?.action_id) === index);
  const draftCards = tools
    .filter((tool) => tool.status === "ok" && tool.data?.kind === "knowledge_page_draft" && tool.data.version_id)
    .filter((tool, index, list) => list.findIndex((item) => item.data?.version_id === tool.data?.version_id) === index);
  const draftBlocks = useMemo(() => {
    const batchCounts = new Map<string, number>();
    draftCards.forEach((tool) => {
      const batchId = tool.data?.batch_id;
      if (batchId) batchCounts.set(batchId, (batchCounts.get(batchId) ?? 0) + 1);
    });
    const seen = new Set<string>();
    const blocks: ({ type: "single"; tool: (typeof draftCards)[number] } | { type: "batch"; batchId: string; tools: typeof draftCards })[] = [];
    draftCards.forEach((tool) => {
      const batchId = tool.data?.batch_id;
      if (!batchId || (batchCounts.get(batchId) ?? 0) < 2) {
        blocks.push({ type: "single", tool });
        return;
      }
      if (seen.has(batchId)) return;
      seen.add(batchId);
      blocks.push({
        type: "batch",
        batchId,
        tools: draftCards.filter((item) => item.data?.batch_id === batchId),
      });
    });
    return blocks;
  }, [draftCards]);
  // render_chart 工具回执：按 chart_id 建立当前消息的图表映射与解析失败映射，供正文占位符使用
  const { chartSpecs, chartFailures } = useMemo(() => {
    const specs: Record<string, ChartSpec> = {};
    const failures: Record<string, ChartFailure> = {};
    for (const tool of message.tools ?? []) {
      if (tool.status !== "ok" || tool.data?.kind !== "chart") continue;
      const chartId = tool.data.chart_id;
      if (!chartId) continue;
      const result = validateChartSpec(tool.data.spec);
      if (result.ok) {
        specs[chartId] = result.spec;
      } else {
        failures[chartId] = {
          chartId,
          title: tool.data.title || tool.data.display?.target || "未命名图表",
          error: result.error,
          spec: tool.data.spec,
        };
      }
    }
    return { chartSpecs: specs, chartFailures: failures };
  }, [message.tools]);
  const chartTools = useMemo(
    () =>
      (message.tools ?? []).filter(
        (tool) =>
          tool.status === "ok" &&
          tool.data?.kind === "chart" &&
          tool.data.chart_id &&
          chartSpecs[tool.data.chart_id],
      ),
    [message.tools, chartSpecs],
  );
  // 后端 render_chart 校验失败的卡片：提供重试入口，错误明细只随隐藏参数回传，不展示给用户
  const chartToolErrors = useMemo(
    () =>
      (message.tools ?? []).filter(
        (tool) => tool.name === "render_chart" && tool.status === "error" && tool.data?.kind === "chart_error",
      ),
    [message.tools],
  );
  const referencedCharts = useMemo(() => {
    const text = parts
      .filter((part): part is { type: "text"; text: string } => part.type === "text")
      .map((part) => part.text)
      .join("\n");
    return referencedChartIds(`${message.content}\n${text}`);
  }, [parts, message.content]);
  const unreferencedCharts = chartTools.filter(
    (tool) => !referencedCharts.has(tool.data?.chart_id ?? ""),
  );
  const unreferencedChartFailures = Object.values(chartFailures).filter(
    (failure) => !referencedCharts.has(failure.chartId ?? ""),
  );
  const lastTextIndex = parts.reduce(
    (index, part, current) => (part.type === "text" ? current : index),
    -1,
  );

  if (message.role === "user") {
    if (focus || expanded) {
      return (
        <div
          className={`border-b border-light-outline-variant dark:border-dark-outline-variant ${
            expanded ? "pb-gutter-sm" : "pb-gutter-md"
          }`}
        >
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">研究问题：</span>
          <span className="whitespace-pre-wrap font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{message.content}</span>
          {files.length > 0 && (
            <div className="mt-gutter-xs flex flex-col gap-gutter-xs">
              {files.map((file, index) => (
                <MessageFileCard key={`${file.id}-${index}`} file={file} />
              ))}
            </div>
          )}
        </div>
      );
    }
    return (
      // 用户消息：右对齐胶囊气泡，主题淡色容器（primary-container）底，柔和区别于助手排版
      <div className="flex justify-end">
        <UserBubble content={message.content} files={files} knowledge={message.knowledge} createdAt={message.createdAt} />
      </div>
    );
  }

  return (
    <article className="flex flex-col gap-gutter-md">
      {/* 专注/展开画布按设计稿不显示过程卡与提问卡 */}
      {!focus && !expanded && (
        <RetrievalStatus
          tools={tools}
          activity={activity}
          running={running}
          onOpenDetails={() => openToolDetails()}
          onOpenTool={(toolId) => openToolDetails(toolId)}
        />
      )}

      <div className="chat-report font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
        {parts.length > 0 ? (
          <div className="flex flex-col gap-gutter-md">
            {parts.map((part, index) =>
              part.type === "text" ? (
                showCaret && index === lastTextIndex ? (
                  <StreamingMarkdown
                    key={`text-${index}`}
                    content={part.text}
                    files={files}
                    chartSpecs={chartSpecs}
                    chartFailures={chartFailures}
                    allowChartRetry={interactiveReady}
                  />
                ) : (
                  <MarkdownContent
                    key={`text-${index}`}
                    content={part.text}
                    files={files}
                    chartSpecs={chartSpecs}
                    chartFailures={chartFailures}
                    allowChartRetry={interactiveReady}
                  />
                )
              ) : files.length > 2 ? null : (
                <MessageFileCard key={`file-${part.file.id}-${index}`} file={part.file} />
              ),
            )}
            {files.length > 2 && <MessageFileGroup files={files} />}
            {!parts.some((part) => part.type === "text" && part.text) && showCaret && (
              <span className="of-caret" />
            )}
          </div>
        ) : (
          <>
            {showCaret ? (
              <StreamingMarkdown
                content={message.content}
                chartSpecs={chartSpecs}
                chartFailures={chartFailures}
                allowChartRetry={interactiveReady}
              />
            ) : (
              <MarkdownContent
                content={message.content}
                chartSpecs={chartSpecs}
                chartFailures={chartFailures}
                allowChartRetry={interactiveReady}
              />
            )}
            {message.content === "" && showCaret && <span className="of-caret" />}
          </>
        )}
      </div>

      {interactiveReady && actionCards.length > 0 && (
        <div className="flex flex-col gap-gutter-sm animate-context-fade-in">
          {actionCards.map((tool) => (
            <KnowledgeActionCard key={tool.id} data={tool.data} />
          ))}
        </div>
      )}

      {interactiveReady && draftBlocks.length > 0 && (
        <div className="flex flex-col gap-gutter-sm animate-context-fade-in">
          {draftBlocks.map((block) =>
            block.type === "batch" ? (
              <KnowledgeEditBatchCard
                key={`batch-${block.batchId}`}
                batchId={block.batchId}
                conversationId={block.tools[0]?.data?.conversation_id ?? null}
                initialItems={block.tools.map((tool) => ({
                  page_id: tool.data?.page_id ?? "",
                  version_id: tool.data?.version_id ?? "",
                  title: tool.data?.title || tool.data?.page_id || "未命名知识页",
                  format: (tool.data?.format === "html" ? "html" : "markdown") as "markdown" | "html",
                  version_no: tool.data?.version_no ?? 0,
                  change_summary: tool.data?.change_summary ?? "",
                  status: (tool.data?.version_status || "pending") as "pending" | "published" | "superseded" | "discarded",
                  warnings: [],
                  preflight: null,
                }))}
              />
            ) : (
              <AgentEditCard key={block.tool.id} data={block.tool.data} />
            ),
          )}
        </div>
      )}

      {interactiveReady && chartToolErrors.length > 0 && (
        <div className="flex flex-col gap-gutter-sm animate-context-fade-in">
          {chartToolErrors.map((tool) => (
            <ChartErrorCard
              key={`chart-tool-error-${tool.id}`}
              title={tool.data?.display?.target || "未命名图表"}
              errors={tool.data?.errors ?? []}
              raw={tool.args}
              allowRetry
              hideDetails
            />
          ))}
        </div>
      )}

      {interactiveReady && unreferencedChartFailures.length > 0 && (
        <div className="flex flex-col gap-gutter-sm animate-context-fade-in">
          {unreferencedChartFailures.map((failure, index) => (
            <ChartErrorCard
              key={`chart-failure-${failure.chartId ?? index}`}
              {...failure}
              allowRetry
              hideDetails
            />
          ))}
        </div>
      )}

      {interactiveReady && unreferencedCharts.length > 0 && (
        <div className="flex flex-col gap-gutter-sm animate-context-fade-in">
          {unreferencedCharts.map((tool) => {
            const spec = chartSpecs[tool.data?.chart_id ?? ""];
            return spec ? (
              <ErrorBoundary key={tool.id} resetKey={tool.id} title="图表渲染失败">
                <EChartsDiagram spec={spec} />
              </ErrorBoundary>
            ) : null;
          })}
        </div>
      )}

      <CitationBadges citations={citations} />

      {open && tools.length > 0 && (
        <ToolDrawer tools={tools} activeToolId={activeToolId} onClose={closeToolDetails} />
      )}
    </article>
  );
}

export default memo(MessageItem);
