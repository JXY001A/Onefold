import type { LabRun } from "../../lib/lab";
import Button from "../ui/button";
import { Badge, EmptyText } from "../ui/kit";
import SelectableRow from "../ui/selectable-row";

type Props = {
  runs: LabRun[];
  selected: string[];
  onToggle: (id: string) => void;
  onFocus: (id: string) => void;
};

function when(value: string | null): string {
  if (!value) return "未记录";
  return new Date(value).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Run 列表：点击行看详情，按钮选择两条做 Diff。 */
export default function RunList({ runs, selected, onToggle, onFocus }: Props) {
  if (runs.length === 0) return <EmptyText>还没有可观察的 Run。</EmptyText>;

  return (
    <div className="flex flex-col border-t border-light-outline-variant dark:border-dark-outline-variant">
      {runs.map((run) => (
        <div
          key={run.id}
          className="flex items-center gap-gutter-sm border-b border-light-outline-variant py-gutter-sm dark:border-dark-outline-variant"
        >
          <SelectableRow
            selected={selected.includes(run.id)}
            onSelect={() => onFocus(run.id)}
            className="min-w-0 flex-1 text-left"
          >
            <div className="flex items-center gap-gutter-sm">
              <span className="truncate font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                {run.question || "未记录问题"}
              </span>
              <Badge tone={run.status === "done" ? "primary" : "neutral"}>{run.status}</Badge>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-gutter-sm font-mono text-mono-sm text-light-outline dark:text-dark-outline">
              <span>{run.spec_preset || "无预设"}</span>
              <span>{run.model || "无模型"}</span>
              <span>{run.tokens_in + run.tokens_out} tok</span>
              <span>{run.citations} 引用</span>
              <span>{when(run.started_at)}</span>
            </div>
          </SelectableRow>
          <Button
            variant={selected.includes(run.id) ? "primary" : "secondary"}
            size="xs"
            onClick={() => onToggle(run.id)}
          >
            {selected.includes(run.id) ? "已选" : "对比"}
          </Button>
        </div>
      ))}
    </div>
  );
}
