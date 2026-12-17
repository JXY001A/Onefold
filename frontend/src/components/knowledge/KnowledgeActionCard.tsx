import { useState } from "react";
import { useToast } from "../../context/ToastContext";
import { cancelKnowledgeAction, confirmKnowledgeAction, reviseKnowledgeAction } from "../../lib/knowledge";
import type { ToolData } from "../../lib/tools";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import { Badge } from "../ui/kit";
import { TextInput } from "../ui/form";
import Icon from "../ui/Icon";

const STATUS_TEXT: Record<string, { label: string; tone: "neutral" | "primary" | "warning" }> = {
  pending: { label: "待确认", tone: "warning" },
  done: { label: "已执行", tone: "primary" },
  failed: { label: "执行失败", tone: "warning" },
  cancelled: { label: "已取消", tone: "neutral" },
  superseded: { label: "已修改", tone: "warning" },
};

/** 会话流中的知识库高风险操作确认卡片：用户点击确认后才真正执行。 */
export default function KnowledgeActionCard({ data }: { data?: ToolData }) {
  const toast = useToast();
  const updateKnowledgeAction = useWorkspace((s) => s.updateKnowledgeAction);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");

  if (!data || data.kind !== "knowledge_confirmation" || !data.action_id) return null;
  const actionId = data.action_id;
  const status = data.status || "pending";
  const statusInfo = STATUS_TEXT[status] ?? STATUS_TEXT.pending;
  const resultSummary = typeof data.result?.summary === "string" ? data.result.summary : "";
  const feedbackEcho = typeof data.result?.feedback === "string" ? data.result.feedback : "";
  const cardTone =
    status === "done"
      ? "border-light-primary/35 bg-light-primary-container/20 dark:border-dark-primary/35 dark:bg-dark-primary-container/20"
      : status === "failed"
        ? "border-light-error/40 bg-light-error/5 dark:border-dark-error/40 dark:bg-dark-error/5"
        : status === "pending"
          ? "border-light-warning/40 bg-light-warning-container/20 dark:border-dark-warning/40 dark:bg-dark-warning-container/20"
          : "border-light-outline-variant bg-light-surface-container-low dark:border-dark-outline-variant dark:bg-dark-surface-container-low";
  const iconTone =
    status === "done"
      ? "text-light-primary dark:text-dark-primary"
      : status === "failed"
        ? "text-light-error-strong dark:text-dark-error"
        : status === "pending"
          ? "text-light-warning-strong dark:text-dark-warning"
          : "text-light-outline dark:text-dark-outline";

  const decide = async (kind: "confirm" | "cancel") => {
    setBusy(true);
    try {
      const action = kind === "confirm" ? await confirmKnowledgeAction(actionId) : await cancelKnowledgeAction(actionId);
      updateKnowledgeAction(actionId, {
        status: action.status,
        result: action.result || {},
        error: action.error,
      });
      if (action.status === "done") toast.push("success", String(action.result?.summary || "操作已执行"));
      else if (action.status === "failed") toast.push("error", action.error || "操作执行失败");
      else if (action.status === "cancelled") toast.push("success", "已取消该操作");
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const revise = async () => {
    const text = feedback.trim();
    if (!text) {
      toast.push("error", "请填写修改意见");
      return;
    }
    setBusy(true);
    try {
      const action = await reviseKnowledgeAction(actionId, text);
      updateKnowledgeAction(actionId, {
        status: action.status,
        result: action.result || {},
        error: action.error,
      });
      setFeedback("");
      toast.push("success", "已把修改意见转交 Agent 重新规划");
      window.dispatchEvent(
        new CustomEvent("onefold:chat-continue", {
          detail: {
            message: `关于刚才的知识库调整方案「${data.summary || "方案"}」，我的修改意见是：${text}。请按这个意见重新规划一套完整方案，并重新生成一张确认卡片。`,
          },
        }),
      );
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`flex flex-col gap-2.5 rounded-md border p-3 ${cardTone}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Icon name="account_tree" size={16} className={`shrink-0 ${iconTone}`} />
          <span className="font-label text-label-md font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
            知识库调整方案
          </span>
        </div>
        <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
      </div>

      <p className="font-headline text-title-md font-semibold leading-snug text-light-on-surface dark:text-dark-on-surface">
        {data.summary}
      </p>

      {data.details && data.details.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-sm border border-light-outline-variant/70 bg-light-surface/50 px-2.5 py-2 dark:border-dark-outline-variant/70 dark:bg-dark-surface/40">
          {data.details.map((detail) => (
            <li
              key={detail}
              className="flex items-start gap-2 break-words font-body text-label-md leading-5 text-light-on-surface-variant dark:text-dark-on-surface-variant"
            >
              <span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-light-primary/70 dark:bg-dark-primary/70" />
              <span>{detail}</span>
            </li>
          ))}
        </ul>
      )}

      {status === "pending" && (
        <div className="flex flex-col gap-2.5 border-t border-light-warning/25 pt-2.5 dark:border-dark-warning/25">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="primary"
              size="sm"
              disabled={busy}
              onClick={() => void decide("confirm")}
              className="!font-medium"
            >
              <span className="flex items-center gap-1">
                <Icon name="check" size={14} />
                {busy ? "处理中…" : data.confirm_label || "确认执行方案"}
              </span>
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => void decide("cancel")}>
              取消
            </Button>
            <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">确认前不会执行</span>
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              方案需要调整？直接告诉 Agent，当前方案不会执行
            </span>
            <div className="flex flex-col gap-1.5 sm:flex-row">
              <TextInput
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void revise();
                  }
                }}
                placeholder="例如：把某个分类改名，或调整页面归属…"
                maxLength={1000}
                disabled={busy}
                aria-label="对知识库调整方案的修改意见"
                className="min-w-0 flex-1 !h-8 !rounded-sm !px-2.5 !text-label-sm"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || !feedback.trim()}
                onClick={() => void revise()}
                className="shrink-0"
              >
                按意见调整
              </Button>
            </div>
          </div>
        </div>
      )}

      {status === "done" && (
        <div className="flex items-start gap-1.5 border-t border-light-primary/20 pt-2 dark:border-dark-primary/20">
          <Icon name="check_circle" size={15} className="mt-0.5 shrink-0 text-light-primary dark:text-dark-primary" />
          <p className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
            {resultSummary || "方案已执行"}
          </p>
        </div>
      )}

      {status === "failed" && (
        <div className="flex items-start gap-1.5 border-t border-light-error/20 pt-2 dark:border-dark-error/20">
          <Icon name="error" size={15} className="mt-0.5 shrink-0 text-light-error-strong dark:text-dark-error" />
          <p className="font-label text-label-sm text-light-error-strong dark:text-dark-error">{data.error || "执行失败"}</p>
        </div>
      )}

      {status === "cancelled" && (
        <p className="border-t border-light-outline-variant pt-2 font-label text-label-xs text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
          用户已取消，未执行任何变更。
        </p>
      )}

      {status === "superseded" && (
        <div className="flex flex-col gap-1 border-t border-light-warning/25 pt-2 dark:border-dark-warning/25">
          <p className="font-label text-label-xs text-light-warning-strong dark:text-dark-warning">
            已提交修改意见，原方案未执行，等待 Agent 重新规划。
          </p>
          {feedbackEcho && (
            <p className="font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              修改意见：{feedbackEcho}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
