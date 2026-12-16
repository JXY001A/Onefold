import { Link } from "react-router-dom";
import type { ToolData } from "../../lib/tools";
import { STATUS_LABEL } from "../../lib/knowledge";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import { Badge } from "../ui/kit";
import Icon from "../ui/Icon";

/** 主会话里的知识页草稿回执：明确标注待确认，不暗示已发布。 */
export default function AgentEditCard({ data }: { data?: ToolData }) {
  const openKnowledgePreview = useWorkspace((s) => s.openKnowledgePreview);
  if (!data || data.kind !== "knowledge_page_draft" || !data.page_id || !data.version_id) return null;
  const action = data.action === "update" ? "修改草稿" : "新建草稿";
  const status = data.version_status || "pending";
  const statusTone = status === "published" ? "primary" : status === "pending" ? "warning" : "neutral";
  const released = status !== "pending";
  return (
    <div className="flex flex-col gap-2 rounded-md border border-light-primary/40 bg-light-primary-container/30 p-3 dark:border-dark-primary/40 dark:bg-dark-primary-container/30">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="edit_note" size={16} className="text-light-primary dark:text-dark-primary" />
        <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">{action}</span>
        <Badge tone={statusTone}>{STATUS_LABEL[status] ?? status}</Badge>
        <span className="min-w-0 flex-1 truncate font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {data.title || data.page_id}
        </span>
      </div>
      {data.change_summary && (
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">{data.change_summary}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="xs"
          title="在右侧面板预览，不离开当前会话"
          onClick={() =>
            openKnowledgePreview({
              versionId: data.version_id as string,
              pageId: data.page_id as string,
              title: data.title || data.page_id || "知识页",
            })
          }
        >
          <Icon name="visibility" size={14} />
          {released ? "查看版本" : "在右侧预览"}
        </Button>
        {data.page_id && (
          <Link
            to={`/knowledge?page=${data.page_id}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-sm px-2 py-1.5 font-label text-label-sm text-light-on-surface-variant outline-none hover:bg-light-surface-container-high focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high dark:focus-visible:outline-dark-primary"
          >
            打开知识页
          </Link>
        )}
      </div>
      <p className="font-label text-label-sm text-light-outline dark:text-dark-outline">
        {released
          ? "该版本已处理；右侧可查看当前版本内容。"
          : "尚未发布：在右侧面板确认后才会更新线上内容与 RAG 索引，当前会话不会中断。"}
      </p>
    </div>
  );
}
