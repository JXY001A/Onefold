export type MemoryConfirmState = { type: "single"; id: string } | { type: "clearAll" } | null;

export type MemoryConfirmSpec = {
  title: string;
  desc: string;
  confirmText: string;
  run: () => void;
};

/** 删除确认文案与动作：页面只负责展示和关闭。 */
export function buildConfirm(
  confirm: MemoryConfirmState,
  removeItem: (id: string) => void,
  clearAllItems: () => void,
  done: () => void,
): MemoryConfirmSpec | null {
  if (confirm?.type === "single") {
    return {
      title: "删除这条记忆？",
      desc: "删除后该记忆将从记忆库移除，AI 在后续研究对话中不再引用该信息。",
      confirmText: "确认删除",
      run: () => {
        removeItem(confirm.id);
        done();
      },
    };
  }
  if (confirm?.type === "clearAll") {
    return {
      title: "清空全部记忆？",
      desc: "此操作将删除当前保存的全部记忆，删除后 AI 将无法在后续对话中继续召回你的背景、偏好与项目上下文，且无法撤销。",
      confirmText: "清空全部",
      run: () => {
        clearAllItems();
        done();
      },
    };
  }
  return null;
}
