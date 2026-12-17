import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { RunActivity } from "../../lib/activity";
import { defaultActivityText } from "../../lib/activity";
import { ATTACHMENT_MAX_COUNT, ATTACHMENT_MAX_MB } from "../../lib/attachments";
import Icon from "../ui/Icon";
import { RunningSpinner } from "./RunActivity";

type Props = {
  running: boolean;
  activity?: RunActivity | null;
  disabledReason?: string;
  uploadingCount: number;
  failedCount: number;
  canAttach: boolean;
  /** 游客配额：默认展示在输入底座下方辅助行左侧 */
  quota?: { used: number; limit: number; exhausted: boolean } | null;
};

/** 输入底座下方辅助行：游客配额 / 运行状态 / 附件状态 + 键盘操作提示。 */
export default function ComposerHint({
  running,
  activity,
  disabledReason,
  uploadingCount,
  failedCount,
  canAttach,
  quota = null,
}: Props) {
  let tone = "text-light-outline dark:text-dark-outline";
  let icon: string | null = "info";
  let spin = false;
  let dot = false;
  let content: ReactNode;
  let right = "Enter 发送 · Shift + Enter 换行";

  if (running) {
    icon = null;
    dot = true;
    const tool = activity?.tool;
    const main = tool?.label
      ? `正在执行：${tool.label}${tool.target ? `「${tool.target}」` : ""}`
      : activity?.text || defaultActivityText(activity?.state ?? "thinking");
    content = main;
    right = "点击停止按钮中断";
  } else if (quota?.exhausted) {
    tone = "text-light-warning-strong dark:text-dark-warning";
    icon = "info";
    content = (
      <>
        游客免费体验已用完。
        <Link to="/login" state={{ from: "/chat" }} className="ml-1 underline">
          注册后继续
        </Link>
      </>
    );
    right = "";
  } else if (disabledReason) {
    icon = "info";
    content = disabledReason;
    right = "";
  } else if (failedCount > 0) {
    tone = "text-light-error-strong dark:text-dark-error";
    icon = "error";
    content = `有 ${failedCount} 个附件处理失败，请移除后重新添加`;
    right = "";
  } else if (uploadingCount > 0) {
    tone = "text-light-primary dark:text-dark-primary";
    icon = "progress_activity";
    spin = true;
    content = `正在处理 ${uploadingCount} 个附件，完成后即可发送`;
    right = "";
  } else if (quota) {
    icon = null;
    content = (
      <>
        游客体验 · 剩余 {Math.max(0, quota.limit - quota.used)} 轮
        <span className="mx-1 text-light-outline-variant dark:text-dark-outline-variant">·</span>
        <Link
          to="/login"
          state={{ from: "/chat" }}
          className="text-light-on-primary-container hover:underline dark:text-dark-primary"
        >
          登录
        </Link>
      </>
    );
  } else if (!canAttach) {
    icon = "lock";
    content = (
      <>
        游客可先体验对话；
        <Link to="/login" state={{ from: "/chat" }} className="mx-0.5 underline">
          登录
        </Link>
        后可上传图片、文档附件
      </>
    );
  } else {
    icon = null;
    content = `拖拽、粘贴或点击「添加」传入图片/文档（最多 ${ATTACHMENT_MAX_COUNT} 个，单文件 ≤ ${ATTACHMENT_MAX_MB}MB）`;
  }

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-gutter-md gap-y-1 px-1.5 font-label text-label-sm">
      <span className={`flex min-w-0 flex-1 items-center gap-2 ${tone}`}>
        {dot ? (
          <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-light-primary dark:bg-dark-primary" aria-hidden="true" />
        ) : spin && running ? (
          <RunningSpinner size="sm" />
        ) : icon ? (
          <Icon name={icon} size={13} className={`shrink-0 ${spin ? "of-spin" : ""}`} />
        ) : null}
        <span className="min-w-0 leading-4">{content}</span>
      </span>
      {right && <span className="shrink-0 font-mono text-mono-sm text-light-outline dark:text-dark-outline">{right}</span>}
    </div>
  );
}
