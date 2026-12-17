import type { LabDetail } from "../../lib/lab";
import { TRACE_LABEL } from "../../lib/lab";
import { Badge, EmptyText } from "../ui/kit";

type Props = { detail: LabDetail };

function value(input: unknown): string {
  if (input === null || input === undefined || input === "") return "未记录";
  if (typeof input === "object") return JSON.stringify(input);
  return String(input);
}

/** Run 详情：配置摘要 + 执行时间线；不展示未脱敏的工具参数。 */
export default function RunDetail({ detail }: Props) {
  const { run, spec, trace, citations, answer } = detail;
  return (
    <div className="flex flex-col gap-gutter-md">
      <div>
        <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">Run 详情</h3>
        <p className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {run.question}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-gutter-sm font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <span>状态：{run.status}</span>
        <span>耗时：{run.duration_ms ?? "未记录"} ms</span>
        <span>输入：{run.tokens_in} tok</span>
        <span>输出：{run.tokens_out} tok</span>
        <span>引用：{run.citations}</span>
        <span>Trace：{run.trace_steps} 步</span>
      </div>

      <div className="flex flex-col gap-1">
        <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">生效配置</span>
        {Object.keys(spec).length === 0 ? (
          <EmptyText>早期运行未记录配置。</EmptyText>
        ) : (
          <div className="flex flex-col gap-0.5 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span>模型：{value(spec.model)}</span>
            <span>工具：{value(spec.tools)}</span>
            <span>步数上限：{value(spec.max_steps)}</span>
            <span>历史：{value(spec.history)}</span>
            <span>记忆：{value(spec.memory)}</span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">执行时间线</span>
        {trace.length === 0 ? (
          <EmptyText>本轮没有 Trace。</EmptyText>
        ) : (
          trace.map((step) => (
            <div key={step.step} className="border-b border-light-outline-variant py-1.5 last:border-0 dark:border-dark-outline-variant">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                  {step.step}. {TRACE_LABEL[step.kind] ?? step.kind}
                  {step.name ? ` · ${step.name}` : ""}
                </span>
                <Badge tone={step.error ? "warning" : "neutral"}>{step.error ? "降级" : `${step.elapsed_ms}ms`}</Badge>
              </div>
              {step.error && <p className="mt-0.5 font-body text-body-sm text-light-error-strong dark:text-dark-error">{step.error}</p>}
            </div>
          ))
        )}
      </div>

      {citations.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">引用来源</span>
          {citations.map((item) => (
            <span key={item.id} className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {item.id} · {item.filename || item.url || "未命名"} {item.page ? `p.${item.page}` : ""}
            </span>
          ))}
        </div>
      )}

      {answer && (
        <div>
          <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">回答摘要</span>
          <p className="mt-1 whitespace-pre-wrap font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">{answer}</p>
        </div>
      )}
    </div>
  );
}
