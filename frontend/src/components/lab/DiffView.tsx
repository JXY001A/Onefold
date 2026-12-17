import type { LabDiff, DiffSection } from "../../lib/lab";
import { Badge } from "../ui/kit";

type Props = { diff: LabDiff };

const SECTION_LABEL: Record<string, string> = {
  meta: "运行",
  spec: "配置",
  context: "上下文",
  retrieval: "检索",
  tools: "工具",
  citations: "引用",
  outcome: "结果",
  cost: "成本",
};

function value(input: unknown): string {
  if (input === null || input === undefined || input === "") return "未记录";
  if (typeof input === "boolean") return input ? "是" : "否";
  if (typeof input === "object") return JSON.stringify(input);
  return String(input);
}

function Section({ section }: { section: DiffSection }) {
  return (
    <section className="flex flex-col gap-1 border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
      <h4 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
        {SECTION_LABEL[section.section] ?? section.section}
      </h4>
      <div className="grid grid-cols-[minmax(90px,1fr)_1fr_1fr_72px] gap-x-gutter-sm font-mono text-mono-sm">
        <span className="text-light-outline dark:text-dark-outline">字段</span>
        <span className="text-light-outline dark:text-dark-outline">Run A</span>
        <span className="text-light-outline dark:text-dark-outline">Run B</span>
        <span className="text-light-outline dark:text-dark-outline">状态</span>
        {section.items.map((item) => (
          <div key={item.key} className="contents">
            <span className="truncate text-light-on-surface-variant dark:text-dark-on-surface-variant">{item.key}</span>
            <span className="truncate text-light-on-surface dark:text-dark-on-surface">{value(item.left)}</span>
            <span className="truncate text-light-on-surface dark:text-dark-on-surface">{value(item.right)}</span>
            <Badge tone={item.status === "changed" ? "primary" : item.status === "missing" ? "warning" : "neutral"}>
              {item.status === "changed" ? "变化" : item.status === "missing" ? "缺失" : "相同"}
            </Badge>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Run Diff：先给结论，再按 section 展示左右差异；不画图表。 */
export default function DiffView({ diff }: Props) {
  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="rounded-md bg-light-surface-container-high p-gutter-md dark:bg-dark-surface-container-high">
        <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
          同任务对比：{diff.left.run.question}
        </p>
        <p className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {diff.comparable ? "两次 Run 的任务指纹一致。" : "任务指纹不一致，不能做单变量对比。"}
        </p>
        {diff.confounders.length > 0 && (
          <p className="mt-1 font-label text-label-sm text-light-warning-strong dark:text-dark-warning">
            未受控变量：{diff.confounders.join("、")}；结论仅作参考。
          </p>
        )}
      </div>
      {diff.sections.map((section) => (
        <Section key={section.section} section={section} />
      ))}
    </div>
  );
}
