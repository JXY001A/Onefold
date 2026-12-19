import { create } from "zustand";
import type { Dispatch, SetStateAction } from "react";
import type { FileRef } from "../lib/files";
import {
  deleteConversation as deleteConversationApi,
  fetchConversations,
  fetchMessages,
  type ChatMessage,
  type Conversation,
} from "../lib/chat";
import { ensureSession } from "../lib/session";

export type InspectorKnowledgeTab = {
  versionId: string;
  pageId: string;
  title: string;
  /** 每次重新打开/tab 激活时递增，驱动预览重新拉取并刷新 iframe */
  nonce?: number;
};

export type KnowledgeReviewItem = {
  versionId: string;
  pageId: string;
  title: string;
  status: string;
};

export type KnowledgeReviewScope = "batch" | "conversation";

export type KnowledgeReviewState = {
  batchId: string;
  conversationId: string | null;
  scope: KnowledgeReviewScope;
  items: KnowledgeReviewItem[];
  activeVersionId: string | null;
};

export type SavedKnowledgeReview = {
  conversationId: string;
  batchId: string;
  versionId?: string;
  scope?: KnowledgeReviewScope;
};

const REVIEW_STORAGE_KEY = "onefold:knowledge-review";

/** 刷新后恢复右侧队列所需的最小信息（只存 ID，不存业务数据）。 */
export function readSavedKnowledgeReview(): SavedKnowledgeReview | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(REVIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedKnowledgeReview;
    return parsed?.conversationId && parsed?.batchId ? parsed : null;
  } catch {
    return null;
  }
}

export function clearSavedKnowledgeReview(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(REVIEW_STORAGE_KEY);
}

function writeSavedKnowledgeReview(review: {
  conversationId: string | null;
  batchId: string;
  activeVersionId?: string | null;
  scope?: KnowledgeReviewScope;
}): void {
  if (typeof window === "undefined" || !review.conversationId) return;
  const payload: SavedKnowledgeReview = {
    conversationId: review.conversationId,
    batchId: review.batchId,
    ...(review.activeVersionId ? { versionId: review.activeVersionId } : {}),
    ...(review.scope ? { scope: review.scope } : {}),
  };
  window.localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(payload));
}

type WorkspaceState = {
  conversations: Conversation[];
  activeId: string | null;
  messages: ChatMessage[];
  /** 正在流式生成的会话消息缓存：切换会话时后台继续更新，不污染当前视图 */
  messagesByConversation: Record<string, ChatMessage[]>;
  /** 当前流式目标 key：真实会话 ID，或新建会话未收到 meta 前的占位 key */
  streamingKey: string | null;
  ready: boolean;
  loading: boolean;
  error: string | null;
  /** 流式生成中：删除会话/新建会话在此期间禁用，但允许切换其他会话查看 */
  running: boolean;
  // 外壳与检查器 UI 状态
  navCollapsed: boolean;
  inspectorOpen: boolean;
  inspectorExpanded: boolean;
  focusMode: boolean;
  /** 右侧文件预览 tab；activeFileId 非空时覆盖上下文洞察 */
  inspectorFiles: FileRef[];
  activeFileId: string | null;
  /** 右侧知识页版本预览 tab（会话内点击 Agent 草稿预览时打开，不离开会话） */
  inspectorKnowledge: InspectorKnowledgeTab[];
  activeKnowledgeId: string | null;
  /** 右侧待确认队列：按批次连续预览并确认/放弃 */
  knowledgeReview: KnowledgeReviewState | null;
  /** 草稿状态版本号：发布/放弃后递增，驱动批次卡片重新拉取后端事实 */
  knowledgeRevision: number;
  // 动作
  init: (identityKey?: string | null) => Promise<void>;
  refresh: () => Promise<void>;
  open: (id: string) => Promise<void>;
  removeConversation: (id: string) => Promise<void>;
  startNew: () => void;
  setActiveId: (id: string | null) => void;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  /** 流式更新指定会话的消息：当前正在看它则同步 messages，否则只写缓存 */
  setConversationMessages: (
    conversationId: string | null,
    updater: SetStateAction<ChatMessage[]>,
  ) => void;
  /** 开始流式会话：记录目标会话并备份当前消息缓存 */
  beginStreamConversation: (conversationId: string | null) => void;
  /** 首轮新建会话收到服务端 ID 后，把占位缓存迁移到真实会话 ID */
  bindStreamConversation: (fromConversationId: string | null, toConversationId: string) => void;
  finishStreamConversation: () => void;
  setError: (e: string | null) => void;
  setRunning: (v: boolean) => void;
  toggleNav: () => void;
  setInspectorOpen: (v: boolean) => void;
  toggleExpanded: () => void;
  setFocusMode: (v: boolean) => void;
  openFile: (file: FileRef) => void;
  closeFile: (id: string) => void;
  setActiveFile: (id: string | null) => void;
  openKnowledgePreview: (tab: InspectorKnowledgeTab) => void;
  closeKnowledgePreview: (versionId: string) => void;
  setActiveKnowledge: (versionId: string | null) => void;
  updateKnowledgeDraftStatus: (versionId: string, status: string) => void;
  openKnowledgeReview: (
    batchId: string,
    items: KnowledgeReviewItem[],
    activeVersionId?: string | null,
    conversationId?: string | null,
    scope?: KnowledgeReviewScope,
  ) => void;
  closeKnowledgeReview: () => void;
  setReviewActive: (versionId: string) => void;
  updateKnowledgeAction: (actionId: string, patch: Record<string, unknown>) => void;
};

let initializedFor: string | null | undefined;
let initSeq = 0;
let openSeq = 0;
let knowledgePreviewSeq = 0;
let filePreviewSeq = 0;
// 新建会话首轮在收到 meta.conversation_id 前还没有真实 ID，先用占位 key 保存流消息
const PENDING_STREAM_KEY = "__pending_new_conversation__";

/** 首屏按视口宽度决定初始形态：窄屏收导航、关检查器，避免中栏被挤压。 */
const wide = typeof window !== "undefined" ? window.innerWidth : 1440;

/** 全局工作区：左导航与研究工作区共用同一份会话/消息状态。 */
export const useWorkspace = create<WorkspaceState>((set, get) => ({
  conversations: [],
  activeId: null,
  messages: [],
  messagesByConversation: {},
  streamingKey: null,
  ready: false,
  loading: false,
  error: null,
  running: false,
  navCollapsed: wide < 1024,
  inspectorOpen: true,
  inspectorExpanded: false,
  focusMode: false,
  inspectorFiles: [],
  activeFileId: null,
  inspectorKnowledge: [],
  activeKnowledgeId: null,
  knowledgeReview: null,
  knowledgeRevision: 0,

  init: async (identityKey = null) => {
    // 身份变化（游客→登录、切换账号）必须按新身份重建工作区，否则首次进对话页拿不到历史会话
    if (initializedFor === identityKey) return;
    initializedFor = identityKey;
    const seq = ++initSeq;
    set({
      ready: false,
      loading: true,
      error: null,
      conversations: [],
      activeId: null,
      messages: [],
      messagesByConversation: {},
      streamingKey: null,
      inspectorFiles: [],
      activeFileId: null,
      inspectorKnowledge: [],
      activeKnowledgeId: null,
      knowledgeReview: null,
    });
    try {
      await ensureSession();
      if (seq !== initSeq) return;
      const list = await fetchConversations();
      if (seq !== initSeq) return;
      set({ conversations: list });
      const latest = list[0];
      if (latest) {
        const history = await fetchMessages(latest.id).catch(() => null);
        if (seq !== initSeq) return;
        if (history) set({ activeId: latest.id, messages: history });
      }
    } catch (e) {
      if (seq === initSeq) set({ error: (e as Error).message });
    } finally {
      if (seq === initSeq) set({ ready: true, loading: false });
    }
  },

  refresh: async () => {
    try {
      set({ conversations: await fetchConversations() });
    } catch (e) {
      set({ error: (e as Error).message });
    }
  },

  open: async (id) => {
    if (id === get().activeId) return;
    // 流式会话优先使用实时缓存，保证切回时看到完整进度而不是旧的数据库历史
    const cached = get().messagesByConversation[id];
    if (cached) {
      set({
        activeId: id,
        messages: cached,
        loading: false,
        error: null,
        inspectorFiles: [],
        activeFileId: null,
        inspectorKnowledge: [],
        activeKnowledgeId: null,
        knowledgeReview: null,
      });
      return;
    }
    const seq = ++openSeq;
    set({ loading: true, error: null });
    try {
      const history = await fetchMessages(id);
      if (seq !== openSeq) return;
      // 加载期间如果该会话已经开始流式输出，以流缓存为准
      const latest = get().messagesByConversation[id] ?? history;
      set({
        activeId: id,
        messages: latest,
        inspectorFiles: [],
        activeFileId: null,
        inspectorKnowledge: [],
        activeKnowledgeId: null,
        knowledgeReview: null,
      });
    } catch (e) {
      if (seq === openSeq) set({ error: (e as Error).message });
    } finally {
      if (seq === openSeq) set({ loading: false });
    }
  },

  removeConversation: async (id) => {
    if (get().running) throw new Error("当前轮次运行中，请先停止后再删除会话");
    const wasActive = get().activeId === id;
    set({ error: null });
    await deleteConversationApi(id);
    const remaining = get().conversations.filter((conv) => conv.id !== id);
    const cache = { ...get().messagesByConversation };
    delete cache[id];
    set({ conversations: remaining, messagesByConversation: cache });
    if (!wasActive) return;
    const next = remaining[0] ?? null;
    set({
      activeId: null,
      messages: [],
      inspectorFiles: [],
      activeFileId: null,
      inspectorKnowledge: [],
      activeKnowledgeId: null,
      knowledgeReview: null,
      loading: remaining.length > 0,
    });
    if (!next) return;
    try {
      const history = await fetchMessages(next.id);
      set({ activeId: next.id, messages: history });
    } catch (e) {
      set({ error: (e as Error).message });
    } finally {
      set({ loading: false });
    }
  },

  startNew: () => {
    if (get().running) return;
    set({
      activeId: null,
      messages: [],
      error: null,
      focusMode: false,
      inspectorFiles: [],
      activeFileId: null,
      inspectorKnowledge: [],
      activeKnowledgeId: null,
      knowledgeReview: null,
    });
  },

  setActiveId: (id) => set({ activeId: id }),
  setMessages: (updater) =>
    set((s) => ({ messages: typeof updater === "function" ? updater(s.messages) : updater })),
  beginStreamConversation: (conversationId) =>
    set((s) => {
      const key = conversationId ?? PENDING_STREAM_KEY;
      const cache = { ...s.messagesByConversation };
      // 启动前把当前视图中的消息备份进缓存，切换会话后流式更新不会丢历史
      if (conversationId && !cache[conversationId]) cache[conversationId] = s.messages;
      if (!conversationId) cache[key] = s.messages;
      return { messagesByConversation: cache, streamingKey: key };
    }),
  setConversationMessages: (conversationId, updater) =>
    set((s) => {
      const key = conversationId ?? PENDING_STREAM_KEY;
      const isActive = conversationId ? s.activeId === conversationId : s.activeId === null;
      // 当前视图的消息可能被知识页状态等局部更新过，优先以 active 视图为准
      const base = isActive ? s.messages : (s.messagesByConversation[key] ?? []);
      const next = typeof updater === "function" ? updater(base) : updater;
      return {
        messagesByConversation: { ...s.messagesByConversation, [key]: next },
        ...(isActive ? { messages: next } : {}),
      };
    }),
  bindStreamConversation: (fromConversationId, toConversationId) =>
    set((s) => {
      const fromKey = fromConversationId ?? PENDING_STREAM_KEY;
      const cache = { ...s.messagesByConversation };
      const messages = cache[fromKey] ?? s.messages;
      cache[toConversationId] = messages;
      if (fromKey !== toConversationId) delete cache[fromKey];
      // 仅当用户仍停留在该新会话时才切 activeId，避免把用户从其他会话强行拉回
      const stillViewing = fromConversationId === null
        ? s.activeId === null
        : s.activeId === fromConversationId;
      return {
        messagesByConversation: cache,
        streamingKey: toConversationId,
        ...(stillViewing ? { activeId: toConversationId, messages } : {}),
      };
    }),
  finishStreamConversation: () => set({ streamingKey: null }),
  setError: (e) => set({ error: e }),
  setRunning: (v) => set({ running: v }),
  toggleNav: () => set((s) => ({ navCollapsed: !s.navCollapsed })),
  setInspectorOpen: (v) => set({ inspectorOpen: v }),
  toggleExpanded: () => set((s) => ({ inspectorExpanded: !s.inspectorExpanded })),
  setFocusMode: (v) => set({ focusMode: v }),
  openFile: (file) => {
    clearSavedKnowledgeReview();
    const nextFile = { ...file, nonce: ++filePreviewSeq };
    set((s) => ({
      inspectorOpen: true,
      inspectorFiles: s.inspectorFiles.some((f) => f.id === file.id)
        ? s.inspectorFiles.map((item) => (item.id === file.id ? nextFile : item))
        : [...s.inspectorFiles, nextFile],
      activeFileId: file.id,
      activeKnowledgeId: null,
      knowledgeReview: null,
    }));
  },
  closeFile: (id) =>
    set((s) => {
      const files = s.inspectorFiles.filter((f) => f.id !== id);
      return {
        inspectorFiles: files,
        activeFileId:
          s.activeFileId === id ? (files[files.length - 1]?.id ?? null) : s.activeFileId,
      };
    }),
  setActiveFile: (id) => {
    clearSavedKnowledgeReview();
    set({ activeFileId: id, activeKnowledgeId: null, knowledgeReview: null });
  },
  openKnowledgePreview: (tab) => {
    clearSavedKnowledgeReview();
    const nextTab: InspectorKnowledgeTab = { ...tab, nonce: ++knowledgePreviewSeq };
    set((s) => ({
      inspectorOpen: true,
      focusMode: false,
      inspectorKnowledge: s.inspectorKnowledge.some((item) => item.versionId === tab.versionId)
        ? s.inspectorKnowledge.map((item) => (item.versionId === tab.versionId ? nextTab : item))
        : [...s.inspectorKnowledge, nextTab],
      activeKnowledgeId: tab.versionId,
      activeFileId: null,
      knowledgeReview: null,
    }));
  },
  closeKnowledgePreview: (versionId) =>
    set((s) => {
      const tabs = s.inspectorKnowledge.filter((item) => item.versionId !== versionId);
      return {
        inspectorKnowledge: tabs,
        activeKnowledgeId:
          s.activeKnowledgeId === versionId ? (tabs[tabs.length - 1]?.versionId ?? null) : s.activeKnowledgeId,
      };
    }),
  setActiveKnowledge: (versionId) => {
    clearSavedKnowledgeReview();
    set({ activeKnowledgeId: versionId, activeFileId: null, knowledgeReview: null });
  },
  updateKnowledgeDraftStatus: (versionId, status) =>
    set((s) => {
      const messageChanged = s.messages.some((message) =>
        message.tools?.some(
          (tool) => tool.data?.version_id === versionId && tool.data?.version_status !== status,
        ),
      );
      const reviewChanged = Boolean(
        s.knowledgeReview?.items.some(
          (item) => item.versionId === versionId && item.status !== status,
        ),
      );
      const messages = messageChanged
        ? s.messages.map((message) =>
            message.tools?.some((tool) => tool.data?.version_id === versionId)
              ? {
                  ...message,
                  tools: message.tools.map((tool) =>
                    tool.data?.version_id === versionId
                      ? { ...tool, data: { ...tool.data, version_status: status } }
                      : tool,
                  ),
                }
              : message,
          )
        : s.messages;
      const knowledgeReview = reviewChanged && s.knowledgeReview
        ? {
            ...s.knowledgeReview,
            items: s.knowledgeReview.items.map((item) =>
              item.versionId === versionId ? { ...item, status } : item,
            ),
          }
        : s.knowledgeReview;
      return {
        messages,
        knowledgeReview,
        knowledgeRevision: messageChanged || reviewChanged ? s.knowledgeRevision + 1 : s.knowledgeRevision,
      };
    }),
  openKnowledgeReview: (batchId, items, activeVersionId = null, conversationId = null, scope = "batch") =>
    set(() => {
      const convId = conversationId ?? get().activeId ?? null;
      const active =
        activeVersionId && items.some((item) => item.versionId === activeVersionId)
          ? activeVersionId
          : (items[0]?.versionId ?? null);
      writeSavedKnowledgeReview({ conversationId: convId, batchId, activeVersionId: active, scope });
      return {
        inspectorOpen: true,
        focusMode: false,
        activeFileId: null,
        activeKnowledgeId: null,
        knowledgeReview: { batchId, conversationId: convId, scope, items, activeVersionId: active },
      };
    }),
  closeKnowledgeReview: () => {
    clearSavedKnowledgeReview();
    set({ knowledgeReview: null });
  },
  setReviewActive: (versionId) =>
    set((s) => {
      if (!s.knowledgeReview) return {};
      writeSavedKnowledgeReview({
        conversationId: s.knowledgeReview.conversationId,
        batchId: s.knowledgeReview.batchId,
        activeVersionId: versionId,
        scope: s.knowledgeReview.scope,
      });
      return { knowledgeReview: { ...s.knowledgeReview, activeVersionId: versionId } };
    }),
  updateKnowledgeAction: (actionId, patch) =>
    set((s) => ({
      messages: s.messages.map((message) =>
        message.tools?.some((tool) => tool.data?.action_id === actionId)
          ? {
              ...message,
              tools: message.tools.map((tool) =>
                tool.data?.action_id === actionId
                  ? { ...tool, data: { ...tool.data, ...patch } }
                  : tool,
              ),
            }
          : message,
      ),
    })),
}));