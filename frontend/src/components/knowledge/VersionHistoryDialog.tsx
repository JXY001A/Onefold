import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  discardKnowledgeVersion,
  fetchKnowledgeVersions,
  rollbackKnowledgeVersion,
  type KnowledgeVersion,
} from "../../lib/knowledge";
import { useToast } from "../../context/ToastContext";
import Button from "../ui/button";
import KnowledgeDialog from "./KnowledgeDialog";
import ConfirmDialog from "./ConfirmDialog";
import { FormatBadge, StatusBadge } from "./KnowledgeBits";

type Props = {
  open: boolean;
  pageId: string;
  currentPublishedVersionId: string | null;
  pendingVersionId: string | null;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
};

export default function VersionHistoryDialog({ open, pageId, currentPublishedVersionId, pendingVersionId, onOpenChange, onChanged }: Props) {
  const toast = useToast();
  const navigate = useNavigate();
  const [versions, setVersions] = useState<KnowledgeVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [rollbackTarget, setRollbackTarget] = useState<KnowledgeVersion | null>(null);
  const [discardTarget, setDiscardTarget] = useState<KnowledgeVersion | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      setVersions(await fetchKnowledgeVersions(pageId));
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pageId]);

  const doRollback = async (version: KnowledgeVersion) => {
    setRollbackTarget(null);
    try {
      const result = await rollbackKnowledgeVersion(pageId, version.id);
      toast.push("success", `已基于 v${version.version_no} 生成待确认版本，请在预览中确认`);
      onOpenChange(false);
      onChanged();
      navigate(`/knowledge/preview/${result.version.id}`);
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    }
  };

  const doDiscard = async (version: KnowledgeVersion) => {
    setDiscardTarget(null);
    try {
      await discardKnowledgeVersion(pageId, version.id);
      toast.push("success", "已放弃待确认版本");
      onChanged();
      await load();
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    }
  };

  return (
    <>
      <KnowledgeDialog open={open} onOpenChange={onOpenChange} title="版本历史" desc="每个已确认版本都会保留；回滚会先生成待确认草稿，不直接覆盖线上。" wide>
        {loading ? (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">加载版本中…</p>
        ) : versions.length === 0 ? (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">还没有版本记录。</p>
        ) : (
          <div className="flex flex-col gap-2">
            {versions.map((version) => {
              const isCurrent = version.id === currentPublishedVersionId;
              const isPending = version.id === pendingVersionId && version.status === "pending";
              return (
                <div key={version.id} className="flex flex-col gap-2 rounded border border-light-outline-variant p-3 dark:border-dark-outline-variant">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface">v{version.version_no}</span>
                    <StatusBadge status={version.status} />
                    {isCurrent && <span className="rounded-sm bg-light-primary-container px-1.5 py-0.5 font-label text-label-xs text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">当前线上</span>}
                    <FormatBadge format={version.content_type} />
                    <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">{new Date(version.created_at).toLocaleString("zh-CN")}</span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {version.change_summary || "（无变更摘要）"}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="xs" onClick={() => navigate(`/knowledge/preview/${version.id}`)}>查看</Button>
                    {version.status === "pending" && (
                      <>
                        <Button variant="primary" size="xs" onClick={() => navigate(`/knowledge/preview/${version.id}`)}>去确认</Button>
                        <Button variant="ghost" size="xs" className="text-light-error-strong dark:text-dark-error" onClick={() => setDiscardTarget(version)}>放弃</Button>
                      </>
                    )}
                    {!isCurrent && !isPending && version.status !== "discarded" && (
                      <Button variant="secondary" size="xs" onClick={() => setRollbackTarget(version)}>回滚为此版本</Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </KnowledgeDialog>
      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        title="回滚版本"
        desc={rollbackTarget ? `将基于 v${rollbackTarget.version_no} 生成新的待确认版本；确认发布前线上内容不会变化。` : ""}
        confirmText="生成回滚草稿"
        danger={false}
        onCancel={() => setRollbackTarget(null)}
        onConfirm={() => { if (rollbackTarget) void doRollback(rollbackTarget); }}
      />
      <ConfirmDialog
        open={Boolean(discardTarget)}
        title="放弃待确认版本"
        desc="放弃后该待确认内容不再提供预览与发布，线上版本不受影响。"
        confirmText="放弃"
        onCancel={() => setDiscardTarget(null)}
        onConfirm={() => { if (discardTarget) void doDiscard(discardTarget); }}
      />
    </>
  );
}
