import type { Skill } from "../../lib/skills";
import { COMPOSER_TOOL_BTN, COMPOSER_TOOL_TONE } from "../../lib/composerStyles";
import AttachFileButton from "./AttachFileButton";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  locked: boolean;
  running: boolean;
  canAttach: boolean;
  canSend: boolean;
  sendTitle?: string;
  valueLength: number;
  maxChars: number;
  onAddFiles: (files: File[]) => void;
  onOpenKnowledge: () => void;
  onSend: () => void;
  onStop: () => void;
};

const SEND_BTN =
  "!h-9 !w-9 shrink-0 !rounded-md !p-0 disabled:!opacity-100 disabled:hover:!bg-light-composer-send-disabled-bg dark:disabled:hover:!bg-dark-composer-send-disabled-bg";
const SEND_READY =
  "!bg-light-primary !text-white hover:!bg-light-primary-hover active:!bg-light-primary-active dark:!bg-dark-primary dark:!text-dark-on-primary dark:hover:!bg-dark-primary dark:active:!bg-dark-primary";
const SEND_DISABLED =
  "!bg-light-composer-send-disabled-bg !text-light-composer-send-disabled-fg dark:!bg-dark-composer-send-disabled-bg dark:!text-dark-composer-send-disabled-fg";

/** 输入卡底部工具栏：附件 + 引用（Skill / 知识库），右侧字数与紧凑发送/停止按钮。 */
export default function ComposerToolbar({
  locked,
  running,
  canAttach,
  canSend,
  sendTitle,
  valueLength,
  maxChars,
  onAddFiles,
  onOpenKnowledge,
  onSend,
  onStop,
}: Props) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <AttachFileButton onFiles={onAddFiles} disabled={locked} canAttach={canAttach} />
        <Button
          variant="ghost"
          size="sm"
          onClick={onOpenKnowledge}
          disabled={locked}
          aria-label="引用 Skill 或知识库内容"
          className={`${COMPOSER_TOOL_BTN} ${COMPOSER_TOOL_TONE}`}
          title="引用 Skill 或知识库内容"
        >
          <Icon name="alternate_email" size={17} />
          引用
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {valueLength > 0 && (
          <span
            className={`font-mono text-mono-sm tabular-nums ${
              valueLength >= maxChars
                ? "text-light-warning-strong dark:text-dark-warning"
                : "text-light-composer-placeholder dark:text-dark-composer-placeholder"
            }`}
          >
            {valueLength}/{maxChars}
          </span>
        )}
        {running ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label="停止 Agent 执行"
            title="停止生成"
            className={`${SEND_BTN} ${SEND_READY}`}
            onClick={onStop}
          >
            <Icon name="stop" size={15} filled />
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="icon"
            aria-label="发送消息"
            title={sendTitle}
            className={`${SEND_BTN} ${canSend ? SEND_READY : `${SEND_DISABLED} cursor-not-allowed`}`}
            onClick={onSend}
            disabled={!canSend}
          >
            <Icon name="arrow_upward" size={18} />
          </Button>
        )}
      </div>
    </div>
  );
}
