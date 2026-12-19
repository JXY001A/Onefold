import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import ChatInput from "../components/chat/ChatInput";
import MessageList from "../components/chat/MessageList";
import SourceInspector from "../components/chat/SourceInspector";
import WorkspaceHeader from "../components/chat/WorkspaceHeader";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { useConversationSkills } from "../hooks/useConversationSkills";
import type { TurnJumpTarget } from "../hooks/useMessageList";
import { useChatAttachments } from "../hooks/useChatAttachments";
import { MAX_MESSAGE_CHARS, fetchChatSuggestions } from "../lib/chat";
import { fetchCategories, fetchKnowledgePage, fetchKnowledgePages, type KnowledgeCategory, type KnowledgePageSummary } from "../lib/knowledge";
import { extractPlan } from "../lib/plan";
import { CHAT_CONTINUE_EVENT, type ChatContinueDetail } from "../lib/modelContext";
import { useWorkspace } from "../store/workspace";
import { useChatStreamContext } from "../context/ChatStreamContext";

export default function Chat() {
  const location = useLocation();
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const [turnJump, setTurnJump] = useState<TurnJumpTarget | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [knowledgePages, setKnowledgePages] = useState<KnowledgePageSummary[]>([]);
  const [knowledgeCategories, setKnowledgeCategories] = useState<KnowledgeCategory[]>([]);
  const [publicKnowledgePages, setPublicKnowledgePages] = useState<KnowledgePageSummary[]>([]);
  const [publicKnowledgeCategories, setPublicKnowledgeCategories] = useState<KnowledgeCategory[]>([]);
  const [selectedKnowledge, setSelectedKnowledge] = useState<KnowledgePageSummary[]>([]);
  const { me } = useAuth();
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
  const {
    running,
    activity,
    error,
    quotaExceeded,
    resetQuota,
    send,
    abort,
    roundSeq,
    streamConversationId,
  } = useChatStreamContext();
  // 只有当前查看的会话正在生成时才展示运行态；切到其他会话时后台流继续但不干扰当前视图
  const activeRunning = running && streamConversationId === activeId;
  const streamElsewhere = running && !activeRunning;
  const activeActivity = activeRunning ? activity : null;
  const activeStreamError =
    streamConversationId === activeId || (streamConversationId === null && activeId === null)
      ? error
      : null;
  const skillState = useConversationSkills(activeId, roundSeq);
  const { attachments, addFiles, remove, clear } = useChatAttachments((message) =>
    toast.push("error", message),
  );


  // 确认卡片提交修改意见或图表重试后，把追问作为新一轮用户消息继续发给 Agent；
  // modelContext 作为隐藏诊断参数随请求提交，不进入用户可见消息正文
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<ChatContinueDetail>).detail;
      if (!detail?.message) return;
      void send(
        detail.message,
        skillState.selectedIds,
        undefined,
        undefined,
        undefined,
        undefined,
        detail.modelContext,
      );
    };
    window.addEventListener(CHAT_CONTINUE_EVENT, handler);
    return () => window.removeEventListener(CHAT_CONTINUE_EVENT, handler);
  }, [send, skillState.selectedIds]);

  // 用户消息点击编辑：把原文回填到输入框，由用户修改后重新发送
  useEffect(() => {
    const handler = (event: Event) => {
      const content = (event as CustomEvent<{ content?: string }>).detail?.content;
      if (typeof content !== "string") return;
      setInput(content);
    };
    window.addEventListener("onefold:chat-edit", handler);
    return () => window.removeEventListener("onefold:chat-edit", handler);
  }, []);

  // 新会话空态推荐问题：身份切换、轮次结束或新建会话时刷新
  useEffect(() => {
    let cancelled = false;
    void fetchChatSuggestions()
      .then((data) => {
        if (!cancelled && data.suggestions.length > 0) setSuggestions(data.suggestions);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [me?.kind, activeId, roundSeq]);

  // 从知识库「让 Agent 修改」跳转过来：预填修改提示并引用对应知识页
  const editTarget = (location.state as { knowledgeEditTarget?: { pageId: string; title?: string } } | null)?.knowledgeEditTarget;
  useEffect(() => {
    if (!editTarget?.pageId) return;
    const { pageId, title } = editTarget;
    setInput((current) => current || `请帮我修改知识页《${title || pageId}》（page_id=${pageId}）：`);
    void fetchKnowledgePage(pageId)
      .then((detail) => {
        setSelectedKnowledge((prev) => (prev.some((item) => item.id === pageId) ? prev : [...prev, detail]));
      })
      .catch(() => undefined);
    navigate("/chat", { replace: true, state: null });
  }, [editTarget, navigate]);

  useEffect(() => {
    if (me?.kind !== "user") {
      setKnowledgePages([]);
      setKnowledgeCategories([]);
      setPublicKnowledgePages([]);
      setPublicKnowledgeCategories([]);
      setSelectedKnowledge([]);
      return;
    }
    let cancelled = false;
    void Promise.all([
      fetchKnowledgePages({ limit: 200 }),
      fetchCategories(),
      fetchKnowledgePages({ limit: 200 }, "public"),
      fetchCategories(false, "public"),
    ])
      .then(([result, cats, publicResult, publicCats]) => {
        if (cancelled) return;
        setKnowledgePages(result.items);
        setKnowledgeCategories(cats.filter((cat) => cat.status === "active"));
        setPublicKnowledgePages(publicResult.items);
        setPublicKnowledgeCategories(publicCats.filter((cat) => cat.status === "active"));
        const available = [...result.items, ...publicResult.items];
        setSelectedKnowledge((prev) => prev.filter((item) => available.some((page) => page.id === item.id)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [me?.kind, roundSeq]);

  const pickKnowledge = (page: KnowledgePageSummary) => {
    setSelectedKnowledge((prev) => (prev.some((item) => item.id === page.id) ? prev : [...prev, page]));
  };

  const removeKnowledge = (pageId: string) => {
    setSelectedKnowledge((prev) => prev.filter((item) => item.id !== pageId));
  };

  const handleSend = () => {
    if (attachments.some((item) => item.status !== "ready")) return;
    const text = input.trim().slice(0, MAX_MESSAGE_CHARS);
    const ready = attachments.filter((item) => item.attachmentId && item.status === "ready");
    if (!text && ready.length === 0 && selectedKnowledge.length === 0) return;
    const attachmentIds = ready.map((item) => item.attachmentId as string);
    const attachmentFiles = ready.map((item) => item.file);
    const knowledgeRefs = selectedKnowledge.map((page) => ({ page_id: page.id, title: page.title }));
    const sentInput = input;
    resetQuota();
    // 服务端确认收到本轮后再清空，失败/配额不足时保留草稿、附件与引用
    void send(text, skillState.selectedIds, attachmentIds, attachmentFiles, knowledgeRefs, () => {
      setInput((current) => (current === sentInput ? "" : current));
      clear();
      setSelectedKnowledge([]);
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
        : streamElsewhere
          ? "另一个会话正在生成中，完成后可继续发送"
          : undefined;
  const jumpToTurn = (target: { runId?: string; turnNo?: number }) => {
    setTurnJump((prev) => ({ ...target, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  return (
    <div className="chat-workspace flex min-w-0 flex-col lg:h-full lg:flex-row">
      <section className="flex min-w-0 flex-col bg-light-surface dark:bg-dark-background lg:min-h-0 lg:flex-1">
        <WorkspaceHeader />
        <div className="lg:min-h-0 lg:flex-1">
          <MessageList
            messages={messages}
            loading={loading}
            plan={activeRunning ? plan : null}
            status={loading ? "加载历史…" : ""}
            activity={activeActivity}
            error={storeError ?? activeStreamError}
            onPick={setInput}
            suggestions={suggestions}
            focus={focusMode}
            expanded={expandedView}
            running={activeRunning}
            conversationId={activeId}
            jumpTurn={turnJump}
          />
        </div>

        <ChatInput
          value={input}
          onChange={setInput}
          onSend={handleSend}
          onStop={abort}
          running={activeRunning}
          disabled={!ready || exhausted || skillState.loading || streamElsewhere}
          variant={focusMode ? "focus" : expandedView ? "expanded" : "main"}
          skills={skillState.available}
          selectedSkillIds={skillState.selectedIds}
          onToggleSkill={toggleSkill}
          attachments={attachments}
          onAddFiles={addFiles}
          onRemoveAttachment={remove}
          activity={activeActivity}
          canAttach={me?.kind === "user"}
          knowledgePages={knowledgePages}
          knowledgeCategories={knowledgeCategories}
          publicKnowledgePages={publicKnowledgePages}
          publicKnowledgeCategories={publicKnowledgeCategories}
          selectedKnowledge={selectedKnowledge}
          onPickKnowledge={pickKnowledge}
          onRemoveKnowledge={removeKnowledge}
          disabledReason={disabledReason}
          quota={me?.quota ? { used: me.quota.used, limit: me.quota.limit, exhausted } : null}
        />
      </section>
      {inspectorOpen && !focusMode && <SourceInspector refreshKey={roundSeq} onJumpTurn={jumpToTurn} />}
    </div>
  );
}
