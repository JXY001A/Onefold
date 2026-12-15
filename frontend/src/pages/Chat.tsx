import { useEffect, useMemo, useState } from "react";
import ChatInput from "../components/chat/ChatInput";
import MessageList from "../components/chat/MessageList";
import QuotaBar from "../components/chat/QuotaBar";
import SourceInspector from "../components/chat/SourceInspector";
import WorkspaceHeader from "../components/chat/WorkspaceHeader";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useConversationSkills } from "../hooks/useConversationSkills";
import { useChatStream } from "../hooks/useChatStream";
import type { TurnJumpTarget } from "../hooks/useMessageList";
import { useChatAttachments } from "../hooks/useChatAttachments";
import { MAX_MESSAGE_CHARS } from "../lib/chat";
import { extractPlan } from "../lib/plan";
import { useWorkspace } from "../store/workspace";

export default function Chat() {
  const [input, setInput] = useState("");
  const [roundSeq, setRoundSeq] = useState(0);
  const [turnJump, setTurnJump] = useState<TurnJumpTarget | null>(null);
  const { me, refresh: refreshMe } = useAuth();
  const toast = useToast();
  const messages = useWorkspace((s) => s.messages);
  const plan = useMemo(() => extractPlan(messages), [messages]);
  const activeId = useWorkspace((s) => s.activeId);
  const ready = useWorkspace((s) => s.ready);
  const loading = useWorkspace((s) => s.loading);
  const storeError = useWorkspace((s) => s.error);
  const focusMode = useWorkspace((s) => s.focusMode);
  const inspectorOpen = useWorkspace((s) => s.inspectorOpen);
  const inspectorExpanded = useWorkspace((s) => s.inspectorExpanded);
  const setMessages = useWorkspace((s) => s.setMessages);
  const setActiveId = useWorkspace((s) => s.setActiveId);
  const setRunning = useWorkspace((s) => s.setRunning);
  const refresh = useWorkspace((s) => s.refresh);
  const skillState = useConversationSkills(activeId, roundSeq);
  const { attachments, addFiles, remove, clear } = useChatAttachments((message) =>
    toast.push("error", message),
  );

  const { running, activity, error, quotaExceeded, resetQuota, send, abort } = useChatStream({
    setMessages,
    conversationId: activeId,
    onConversation: setActiveId,
    onRoundDone: () => {
      setRoundSeq((value) => value + 1);
      void refresh();
      void refreshMe();
    },
  });

  useEffect(() => setRunning(running), [running, setRunning]);

  const handleSend = () => {
    if (attachments.some((item) => item.status !== "ready")) return;
    const text = input.trim().slice(0, MAX_MESSAGE_CHARS);
    const ready = attachments.filter((item) => item.attachmentId && item.status === "ready");
    if (!text && ready.length === 0) return;
    const attachmentIds = ready.map((item) => item.attachmentId as string);
    const attachmentFiles = ready.map((item) => item.file);
    const sentInput = input;
    resetQuota();
    // 服务端确认收到本轮后再清空，失败/配额不足时保留草稿与附件
    void send(text, skillState.selectedIds, attachmentIds, attachmentFiles, () => {
      setInput((current) => (current === sentInput ? "" : current));
      clear();
    });
  };

  const toggleSkill = (skill: Parameters<typeof skillState.toggle>[0]) => {
    void skillState.toggle(skill).catch((exc: Error) => toast.push("error", exc.message));
  };

  const exhausted = quotaExceeded || (me?.quota ? me.quota.used >= me.quota.limit : false);
  const expandedView = inspectorOpen && inspectorExpanded && !focusMode;
  const disabledReason = !ready
    ? "正在准备会话…"
    : skillState.loading
      ? "正在加载可用 Skill…"
      : exhausted
        ? "游客免费体验已用完，注册后可继续研究"
        : undefined;
  const jumpToTurn = (target: { runId?: string; turnNo?: number }) => {
    setTurnJump((prev) => ({ ...target, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  return (
    <div className="chat-workspace flex min-w-0 flex-col lg:h-full lg:flex-row">
      <section className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
        <WorkspaceHeader />
        <div className="lg:min-h-0 lg:flex-1">
          <MessageList
            messages={messages}
            plan={plan}
            status={loading ? "加载历史…" : ""}
            activity={activity}
            error={storeError ?? error}
            onPick={setInput}
            focus={focusMode}
            expanded={expandedView}
            running={running}
            conversationId={activeId}
            jumpTurn={turnJump}
          />
        </div>

        {me?.quota && (
          <div className="px-gutter-xl pb-gutter-sm">
            <QuotaBar used={me.quota.used} limit={me.quota.limit} exhausted={exhausted} />
          </div>
        )}

        <ChatInput
          value={input}
          onChange={setInput}
          onSend={handleSend}
          onStop={abort}
          running={running}
          disabled={!ready || exhausted || skillState.loading}
          variant={focusMode ? "focus" : expandedView ? "expanded" : "main"}
          skills={skillState.available}
          selectedSkillIds={skillState.selectedIds}
          onToggleSkill={toggleSkill}
          attachments={attachments}
          onAddFiles={addFiles}
          onRemoveAttachment={remove}
          activity={activity}
          canAttach={me?.kind === "user"}
          disabledReason={disabledReason}
        />
      </section>
      {inspectorOpen && !focusMode && <SourceInspector refreshKey={roundSeq} onJumpTurn={jumpToTurn} />}
    </div>
  );
}
