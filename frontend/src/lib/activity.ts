/** 单轮运行的实时活动状态：后端 activity 事件与前端本地兜底共用。 */

export type ActivityState =
  | "queued"
  | "thinking"
  | "generating"
  | "tool_running"
  | "finalizing"
  | "done"
  | "cancelled"
  | "error";

export type ActivityTool = {
  name: string;
  label?: string;
  kind?: string;
  target?: string;
};

export type RunActivity = {
  state: ActivityState;
  text: string;
  step?: number | null;
  maxSteps?: number | null;
  tool?: ActivityTool | null;
  startedAt: number;
  updatedAt: number;
};

export type ActivityPatch = Partial<
  Pick<RunActivity, "state" | "text" | "step" | "maxSteps" | "tool">
>;

export function defaultActivityText(state: ActivityState): string {
  switch (state) {
    case "queued":
      return "排队等待执行…";
    case "thinking":
      return "模型思考中…";
    case "generating":
      return "正在生成回答…";
    case "tool_running":
      return "正在执行工具…";
    case "finalizing":
      return "正在整理结果…";
    case "done":
      return "已完成";
    case "cancelled":
      return "已停止";
    case "error":
      return "运行出错";
  }
}
