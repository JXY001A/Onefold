/** Run 级任务计划的前端类型；与后端 PlanState 保持一致。 */

export type PlanStatus = "pending" | "running" | "done" | "failed" | "cancelled";
export type PlanItemStatus = "pending" | "in_progress" | "done" | "failed" | "skipped";

export type PlanItem = {
  id: string;
  title: string;
  status: PlanItemStatus;
};

export type RunPlan = {
  goal: string;
  status: PlanStatus;
  current_item_id: string | null;
  items: PlanItem[];
  counts: Record<string, number>;
  version: number;
  updated_at: string | null;
};

export type PlanToolData = {
  kind: "plan";
  plan: RunPlan;
};
