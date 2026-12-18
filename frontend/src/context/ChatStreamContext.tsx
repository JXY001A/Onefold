import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useChatStream } from "../hooks/useChatStream";
import { useWorkspace } from "../store/workspace";
import { useAuth } from "./AuthContext";

type ChatStreamValue = ReturnType<typeof useChatStream> & {
  /** 每轮结束后递增：用于刷新 Skill 列表、上下文洞察与新会话推荐 */
  roundSeq: number;
};

const ChatStreamContext = createContext<ChatStreamValue | null>(null);

/**
 * 会话运行态提升到应用级：离开 Chat 页面时 SSE 流继续执行并写入 workspace store，
 * 切回 /chat 后可以接着看到运行状态与输出，不会丢进度或卡在“运行中”。
 */
export function ChatStreamProvider({ children }: { children: ReactNode }) {
  const { me, refresh: refreshMe } = useAuth();
  const activeId = useWorkspace((s) => s.activeId);
  const setMessages = useWorkspace((s) => s.setMessages);
  const setActiveId = useWorkspace((s) => s.setActiveId);
  const refreshConversations = useWorkspace((s) => s.refresh);
  const setWorkspaceRunning = useWorkspace((s) => s.setRunning);
  const [roundSeq, setRoundSeq] = useState(0);

  const stream = useChatStream({
    setMessages,
    conversationId: activeId,
    onConversation: setActiveId,
    onRoundDone: () => {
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
    <ChatStreamContext.Provider value={{ ...stream, roundSeq }}>
      {children}
    </ChatStreamContext.Provider>
  );
}

export function useChatStreamContext(): ChatStreamValue {
  const ctx = useContext(ChatStreamContext);
  if (!ctx) throw new Error("useChatStreamContext 必须在 ChatStreamProvider 内使用");
  return ctx;
}
