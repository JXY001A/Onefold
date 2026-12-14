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
import { extractPlan } from "../lib/plan";
import { useWorkspace } from "../store/workspace";

export default function Chat() {
  const [input, setInput] = useState("");
  const [roundSeq, setRoundSeq] = useState(0);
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
  const skillState = useConversationSkills(activeId);

  const { running, status, error, quotaExceeded, resetQuota, send, abort } = useChatStream({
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
    const text = input.trim();
    if (!text) return;
    setInput("");
    resetQuota();
    void send(text, skillState.selectedIds);
  };

  const toggleSkill = (skill: Parameters<typeof skillState.toggle>[0]) => {
    void skillState.toggle(skill).catch((exc: Error) => toast.push("error", exc.message));
  };

  const exhausted = quotaExceeded || (me?.quota ? me.quota.used >= me.quota.limit : false);
  const expandedView = inspectorOpen && inspectorExpanded && !focusMode;

  return (
    <div className="chat-workspace flex min-w-0 flex-col lg:h-full lg:flex-row">
      <section className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
        <WorkspaceHeader />
        <div className="lg:min-h-0 lg:flex-1">
          <MessageList
            messages={messages}
            plan={plan}
            status={loading ? "加载历史…" : status}
            error={storeError ?? error}
            onPick={setInput}
            focus={focusMode}
            expanded={expandedView}
            running={running}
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
        />
      </section>
      {inspectorOpen && !focusMode && <SourceInspector refreshKey={roundSeq} />}
    </div>
  );
}
