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
};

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
  updateKnowledgeAction: (actionId: string, patch: Record<string, unknown>) => void;
};

let initializedFor: string | null | undefined;
let initSeq = 0;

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
      set({ activeId: id, messages: history, inspectorFiles: [], activeFileId: null, inspectorKnowledge: [], activeKnowledgeId: null });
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
  openFile: (file) =>
    set((s) => ({
      inspectorOpen: true,
      inspectorFiles: s.inspectorFiles.some((f) => f.id === file.id)
        ? s.inspectorFiles.map((item) => (item.id === file.id ? file : item))
        : [...s.inspectorFiles, file],
      activeFileId: file.id,
      activeKnowledgeId: null,
    })),
  closeFile: (id) =>
    set((s) => {
      const files = s.inspectorFiles.filter((f) => f.id !== id);
      return {
        inspectorFiles: files,
        activeFileId:
          s.activeFileId === id ? (files[files.length - 1]?.id ?? null) : s.activeFileId,
      };
    }),
  setActiveFile: (id) => set({ activeFileId: id, activeKnowledgeId: null }),
  openKnowledgePreview: (tab) =>
    set((s) => ({
      inspectorOpen: true,
      focusMode: false,
      inspectorKnowledge: s.inspectorKnowledge.some((item) => item.versionId === tab.versionId)
        ? s.inspectorKnowledge.map((item) => (item.versionId === tab.versionId ? tab : item))
        : [...s.inspectorKnowledge, tab],
      activeKnowledgeId: tab.versionId,
      activeFileId: null,
    })),
  closeKnowledgePreview: (versionId) =>
    set((s) => {
      const tabs = s.inspectorKnowledge.filter((item) => item.versionId !== versionId);
      return {
        inspectorKnowledge: tabs,
        activeKnowledgeId:
          s.activeKnowledgeId === versionId ? (tabs[tabs.length - 1]?.versionId ?? null) : s.activeKnowledgeId,
      };
    }),
  setActiveKnowledge: (versionId) => set({ activeKnowledgeId: versionId, activeFileId: null }),
  updateKnowledgeDraftStatus: (versionId, status) =>
    set((s) => ({
      messages: s.messages.map((message) =>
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
      ),
    })),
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