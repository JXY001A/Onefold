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
  ready: boolean;
  loading: boolean;
  error: string | null;
  /** 流式生成中：切换会话/新建在此期间禁用 */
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
let knowledgePreviewSeq = 0;
let filePreviewSeq = 0;

/** 首屏按视口宽度决定初始形态：窄屏收导航、关检查器，避免中栏被挤压。 */
const wide = typeof window !== "undefined" ? window.innerWidth : 1440;

/** 全局工作区：左导航与研究工作区共用同一份会话/消息状态。 */
export const useWorkspace = create<WorkspaceState>((set, get) => ({
  conversations: [],
  activeId: null,
  messages: [],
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
    if (get().running || id === get().activeId) return;
    set({ loading: true, error: null });
    try {
      const history = await fetchMessages(id);
      set({ activeId: id, messages: history, inspectorFiles: [], activeFileId: null, inspectorKnowledge: [], activeKnowledgeId: null, knowledgeReview: null });
    } catch (e) {
      set({ error: (e as Error).message });
    } finally {
      set({ loading: false });
    }
  },

  removeConversation: async (id) => {
    if (get().running) throw new Error("当前轮次运行中，请先停止后再删除会话");
    const wasActive = get().activeId === id;
    set({ error: null });
    await deleteConversationApi(id);
    const remaining = get().conversations.filter((conv) => conv.id !== id);
    set({ conversations: remaining });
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