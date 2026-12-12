import { useEffect, useState } from "react";
import EvidenceRunCard, { type EvidenceSide } from "./EvidenceRunCard";

type DiffItem = { key: string; left: unknown; right: unknown; status: string };
type Section = { section: string; items: DiffItem[] };
type Payload = { question: string; left: EvidenceSide; right: EvidenceSide; sections: Section[] };

function value(input: unknown): string {
  if (input === null || input === undefined) return "未记录";
  if (typeof input === "boolean") return input ? "开" : "关";
  if (Array.isArray(input)) return input.join(", ");
  return String(input);
}

/** 公开证据区：读取真实 Run 的脱敏静态 JSON，展示同任务的两份配置与一条可核验来源。 */
export default function RunDiffSection() {
  const [data, setData] = useState<Payload | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/demo/runs/run-diff.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (alive) setData(json as Payload | null);
      })
      .catch(() => {
        if (alive) setData(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!data) return null;

  const changed = data.sections
    .filter((section) => section.section === "spec" || section.section === "cost")
    .flatMap((section) => section.items)
    .filter((item) => item.status === "changed")
    .slice(0, 5);
  const source = data.left.citations[0] ?? data.right.citations[0];

  return (
    <section
      data-landing-section
      id="evidence"
      className="relative flex min-h-[100dvh] w-full flex-col justify-center border-t border-white/[0.06] bg-cosmic-surface/30 py-10"
    >
      <div className="mx-auto flex w-full max-w-[1320px] flex-col gap-6 px-6 lg:px-12">
        <div className="flex max-w-[760px] flex-col gap-3">
          <span className="font-mono text-[11px] uppercase tracking-widest text-cosmic-primary">
            EVIDENCE, NOT VIBES
          </span>
          <h2 className="text-[28px] font-semibold tracking-tight text-cosmic-text lg:text-[38px]">
            同一个问题，看见两种配置的差别。
          </h2>
          <p className="text-[16px] leading-[1.65] text-cosmic-secondary">
            这不是一张示意图。数据来自本地真实 Run：{data.question}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1fr_1.1fr]">
          <EvidenceRunCard side={data.left} />
          <EvidenceRunCard side={data.right} />
          <div className="cosmic-card flex flex-col gap-3 rounded-2xl p-5">
            <span className="font-mono text-[11px] uppercase tracking-widest text-cosmic-cyan">DIFF</span>
            {changed.length === 0 && <span className="text-[13px] text-cosmic-secondary">两次配置没有可展示的差异。</span>}
            {changed.map((item) => (
              <div key={item.key} className="flex flex-col gap-0.5 border-b border-white/[0.06] pb-2 last:border-0">
                <span className="font-mono text-[12px] text-cosmic-muted">{item.key}</span>
                <span className="font-mono text-[13px] text-cosmic-text">
                  {value(item.left)} <span className="text-cosmic-muted">→</span> {value(item.right)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {source && (
          <div className="cosmic-card flex flex-col gap-2 rounded-2xl p-5">
            <span className="font-mono text-[11px] uppercase tracking-widest text-cosmic-primary">
              可核验来源
            </span>
            <span className="text-[14px] font-semibold text-cosmic-text">
              {source.filename}
              {source.heading_path ? ` · ${source.heading_path}` : ""}
            </span>
            <p className="max-w-[860px] text-[13px] leading-[1.7] text-cosmic-secondary">{source.snippet}</p>
            <span className="font-mono text-[11px] text-cosmic-muted">
              引用编号 {source.id} · 来自本轮真实检索，未使用占位数据
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
