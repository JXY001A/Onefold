import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type SetStateAction } from "react";
import type { ChatMessage } from "../lib/chat";
import { useChatStream } from "../hooks/useChatStream";
import { useWorkspace } from "../store/workspace";
import { useAuth } from "./AuthContext";

type ChatStreamValue = ReturnType<typeof useChatStream> & {
  /** 每轮结束后递增：用于刷新 Skill 列表、上下文洞察与新会话推荐 */
  roundSeq: number;
  /** 当前/最近一次流所属会话 ID：null 表示新建会话首轮 meta 前，或尚未发起过流 */
  streamConversationId: string | null;
};

const ChatStreamContext = createContext<ChatStreamValue | null>(null);

/**
 * 会话运行态提升到应用级：离开 Chat 页面时 SSE 流继续执行并写入 workspace store，
 * 切回 /chat 后可以接着看到运行状态与输出，不会丢进度或卡在“运行中”。
 */
export function ChatStreamProvider({ children }: { children: ReactNode }) {
  const { me, refresh: refreshMe } = useAuth();
  const activeId = useWorkspace((s) => s.activeId);
  const refreshConversations = useWorkspace((s) => s.refresh);
  const setWorkspaceRunning = useWorkspace((s) => s.setRunning);
  const [roundSeq, setRoundSeq] = useState(0);
  // 流目标会话与当前视图解耦：用户可以切到其他会话，旧会话继续在缓存中更新
  const streamTargetRef = useRef<string | null>(null);
  const [streamConversationId, setStreamConversationId] = useState<string | null>(null);

  const setMessagesForStream = useCallback((updater: SetStateAction<ChatMessage[]>) => {
    useWorkspace.getState().setConversationMessages(streamTargetRef.current, updater);
  }, []);

  const handleStreamStart = useCallback((conversationId: string | null) => {
    streamTargetRef.current = conversationId;
    setStreamConversationId(conversationId);
    useWorkspace.getState().beginStreamConversation(conversationId);
  }, []);

  const handleConversation = useCallback((id: string) => {
    const previous = streamTargetRef.current;
    streamTargetRef.current = id;
    setStreamConversationId(id);
    useWorkspace.getState().bindStreamConversation(previous, id);
  }, []);

  const stream = useChatStream({
    setMessages: setMessagesForStream,
    conversationId: activeId,
    onConversation: handleConversation,
    onStreamStart: handleStreamStart,
    onRoundDone: () => {
      useWorkspace.getState().finishStreamConversation();
      setRoundSeq((value) => value + 1);
      void refreshConversations();
      void refreshMe();
    },
  });

  useEffect(() => {
    setWorkspaceRunning(stream.running);
  }, [stream.running, setWorkspaceRunning]);

  // 登录/退出切换身份时中止旧流，避免旧会话的输出写进新身份的消息列表
  const identity = me ? `${me.kind}:${me.id}` : "anonymous";
  const prevIdentityRef = useRef(identity);
  useEffect(() => {
    if (prevIdentityRef.current === identity) return;
    prevIdentityRef.current = identity;
    if (stream.running) stream.abort();
  }, [identity, stream.running, stream.abort]);

  return (
    <ChatStreamContext.Provider value={{ ...stream, roundSeq, streamConversationId }}>
      {children}
    </ChatStreamContext.Provider>
  );
}

export function useChatStreamContext(): ChatStreamValue {
  const ctx = useContext(ChatStreamContext);
  if (!ctx) throw new Error("useChatStreamContext 必须在 ChatStreamProvider 内使用");
  return ctx;
}
