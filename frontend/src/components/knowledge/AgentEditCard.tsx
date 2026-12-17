import type { ToolData } from "../../lib/tools";
import { STATUS_LABEL } from "../../lib/knowledge";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import { Badge } from "../ui/kit";
import Icon from "../ui/Icon";

/** 主会话里的知识页草稿回执：在右侧预览确认后直接发布，无需离开当前会话。 */
export default function AgentEditCard({ data }: { data?: ToolData }) {
  const openKnowledgePreview = useWorkspace((s) => s.openKnowledgePreview);
  if (!data || data.kind !== "knowledge_page_draft" || !data.page_id || !data.version_id) return null;
  const action = data.action === "update" ? "修改草稿" : "新建草稿";
  const status = data.version_status || "pending";
  const statusTone = status === "published" ? "primary" : status === "pending" ? "warning" : "neutral";
  const released = status !== "pending";
  return (
    <div className="flex flex-col gap-2 rounded-md border border-light-primary/35 bg-light-primary-container/25 p-3 dark:border-dark-primary/35 dark:bg-dark-primary-container/25">
      <div className="flex flex-wrap items-center gap-1.5">
        <Icon name="edit_note" size={15} className="text-light-primary dark:text-dark-primary" />
        <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{action}</span>
        <Badge tone={statusTone}>{STATUS_LABEL[status] ?? status}</Badge>
        <span
          className="min-w-0 flex-1 truncate font-label text-label-md font-medium text-light-on-surface dark:text-dark-on-surface"
          title={data.title || data.page_id}
        >
          {data.title || data.page_id}
        </span>
      </div>
      {data.change_summary && (
        <p className="font-body text-label-md leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {data.change_summary}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          variant={released ? "secondary" : "primary"}
          size="sm"
          title="在右侧面板预览，不离开当前会话"
          onClick={() =>
            openKnowledgePreview({
              versionId: data.version_id as string,
              pageId: data.page_id as string,
              title: data.title || data.page_id || "知识页",
            })
          }
          className={released ? "" : "!font-medium"}
        >
          <Icon name="visibility" size={14} />
          {released ? "查看版本" : "在右侧预览"}
        </Button>
      </div>
      <p className="font-label text-label-xs text-light-outline dark:text-dark-outline">
        {released
          ? "该版本已处理，可在右侧查看当前版本内容。"
          : "在右侧预览确认后会自动发布，更新线上内容与 RAG 索引。"}
      </p>
    </div>
  );
}
