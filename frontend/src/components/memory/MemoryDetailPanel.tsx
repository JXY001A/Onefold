import type { MemoryItem } from "../../lib/memory";
import { bucketOf } from "../../lib/memoryCategories";
import { kindLabel, memoryDateTime } from "../../lib/memoryDisplay";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  item: MemoryItem;
  onEdit: () => void;
  onDelete: () => void;
};

const shortId = (id: string | null | undefined) => (id ? id.slice(0, 8) : null);

/** 记忆详情面板：内容、分类、真实采用统计与来源。 */
export default function MemoryDetailPanel({ item, onEdit, onDelete }: Props) {
  const sourceConversation = shortId(item.source_conversation_id);
  const sourceRun = shortId(item.source_run_id);
  const createdAt = item.created_at ?? item.happened_at ?? null;

  return (
    <aside
      aria-label="记忆详情"
      className="flex flex-col rounded border border-light-outline-variant bg-light-surface dark:border-dark-outline-variant dark:bg-dark-surface lg:sticky lg:top-gutter-lg"
    >
      <div className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant px-gutter-lg py-gutter-md dark:border-dark-outline-variant">
        <h2 className="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">记忆详情</h2>
        <div className="flex items-center gap-gutter-xs">
          <Button
            variant="ghost"
            size="xs"
            className="bg-light-surface-container dark:bg-dark-surface-container"
            onClick={onEdit}
          >
            <Icon name="edit" size={15} />
            编辑
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="bg-light-surface-container text-light-error-strong hover:text-light-error-strong dark:bg-dark-surface-container dark:text-dark-error dark:hover:text-dark-error"
            onClick={onDelete}
          >
            <Icon name="delete" size={15} />
            删除
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-gutter-md p-gutter-lg">
        <div className="flex flex-col gap-gutter-xs rounded border border-light-outline-variant bg-light-surface-container-low p-gutter-md dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">记忆内容</span>
          <p className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface">{item.text}</p>
        </div>

        <div className="grid grid-cols-2 gap-x-gutter-md gap-y-gutter-sm border-y border-light-outline-variant py-gutter-sm dark:border-dark-outline-variant">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">分类</span>
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">{bucketOf(item.category)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">记忆类型</span>
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">{kindLabel(item.kind)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">被采用次数</span>
            <span className="font-mono text-mono-sm tabular-nums text-light-primary dark:text-dark-primary">{item.usage_count} 次</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">被提及次数</span>
            <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {item.mention_count} 次
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">置信度</span>
            <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {Math.round(item.confidence * 100)}%
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">创建时间</span>
            <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {memoryDateTime(createdAt)}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">最后更新时间</span>
            <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {memoryDateTime(item.updated_at)}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">最近采用时间</span>
            <span className="font-mono text-mono-sm tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {memoryDateTime(item.last_used_at)}
            </span>
          </div>
          <div className="col-span-2 flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">记忆来源</span>
            <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {sourceConversation
                ? `来自研究对话 ${sourceConversation}`
                : sourceRun
                  ? `来自研究记录 ${sourceRun}`
                  : "无关联会话"}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-gutter-sm rounded-b border-t border-light-outline-variant bg-light-surface-container-low px-gutter-lg py-gutter-md dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
        <Button variant="secondary" size="sm" className="text-light-error-strong dark:text-dark-error" onClick={onDelete}>
          删除记忆
        </Button>
        <Button size="sm" onClick={onEdit}>
          编辑记忆
        </Button>
      </div>
    </aside>
  );
}
