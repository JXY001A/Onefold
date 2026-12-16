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
  mentionOpen: boolean;
};

/** 输入卡下方提示行：附件传入方式、Skill 提示与运行/禁用/解析状态统一展示。 */
export default function ComposerHint({
  running,
  activity,
  disabledReason,
  uploadingCount,
  failedCount,
  canAttach,
  mentionOpen,
}: Props) {
  let tone = "text-light-outline dark:text-dark-outline";
  let icon = "info";
  let spin = false;
  let content: ReactNode;
  let right = "Enter 发送 · Shift+Enter 换行";

  if (mentionOpen) {
    icon = "keyboard";
    content = "↑↓ 选择 · ←→ 展开/收起 · Enter 确认 · Esc 关闭";
    right = "";
  } else if (running) {
    tone = "text-light-primary dark:text-dark-primary";
    icon = "progress_activity";
    spin = true;
    const tool = activity?.tool;
    const main = tool?.label
      ? `正在执行：${tool.label}${tool.target ? `「${tool.target}」` : ""}`
      : activity?.text || defaultActivityText(activity?.state ?? "thinking");
    content = main;
    right = "停止后可继续提问";
  } else if (disabledReason) {
    icon = "info";
    content = disabledReason;
    right = "";
  } else if (failedCount > 0) {
    tone = "text-light-error dark:text-dark-error";
    icon = "error";
    content = `有 ${failedCount} 个附件处理失败，请移除后重新添加`;
    right = "";
  } else if (uploadingCount > 0) {
    tone = "text-light-primary dark:text-dark-primary";
    icon = "progress_activity";
    spin = true;
    content = `正在处理 ${uploadingCount} 个附件，完成后即可发送`;
    right = "";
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
    right = "输入 @ 选择 Skill 或知识页";
  } else {
    content = `拖拽、粘贴或点击「添加」传入图片/文档（最多 ${ATTACHMENT_MAX_COUNT} 个，单文件 ≤ ${ATTACHMENT_MAX_MB}MB）`;
    right = "输入 @ 选择 Skill 或知识页 · Enter 发送";
  }

  return (
    <div className="mt-gutter-xs flex flex-wrap items-center justify-between gap-x-gutter-md gap-y-1 px-1 font-label text-label-sm">
      <span className={`flex min-w-0 flex-1 items-start gap-1.5 ${tone}`}>
        {spin && running ? (
          <RunningSpinner size="sm" className="mt-0.5" />
        ) : (
          <Icon name={icon} size={13} className={`mt-0.5 shrink-0 ${spin ? "of-spin" : ""}`} />
        )}
        <span className="min-w-0 leading-4">{content}</span>
      </span>
      {right && (
        <span className="shrink-0 text-light-outline dark:text-dark-outline">{right}</span>
      )}
    </div>
  );
}
