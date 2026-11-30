export type EvidenceCitation = {
  id: string;
  filename: string;
  page: number | null;
  heading_path: string;
  snippet: string;
  valid: boolean;
};

export type EvidenceSide = {
  label: string;
  spec: { tools?: string[]; max_steps?: number };
  tokens_in: number;
  tokens_out: number;
  duration_ms: number | null;
  citations: EvidenceCitation[];
};

/** 公开证据区的一张 Run 摘要卡。 */
export default function EvidenceRunCard({ side }: { side: EvidenceSide }) {
  return (
    <article className="cosmic-card flex flex-col gap-4 rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[12px] tracking-wider text-cosmic-primary">{side.label}</span>
        <span className="font-mono text-[11px] text-cosmic-muted">
          {side.duration_ms ? `${(side.duration_ms / 1000).toFixed(1)}s` : "未记录"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 font-mono text-[12px] text-cosmic-secondary">
        <span>工具：{side.spec.tools?.length ?? 0}</span>
        <span>步数：{side.spec.max_steps ?? "?"}</span>
        <span>输入：{side.tokens_in} tok</span>
        <span>输出：{side.tokens_out} tok</span>
        <span className="col-span-2">引用：{side.citations.length}</span>
      </div>
    </article>
  );
}
