import type { Citation } from "../../lib/chat";
import Icon from "../ui/Icon";
import SelectableRow from "../ui/selectable-row";

type Props = {
  citations: Citation[];
  selected?: Citation | null;
  onPick?: (citation: Citation) => void;
};

function SourceDetail({ citation }: { citation: Citation }) {
  if (!citation.valid) {
    return (
      <p className="font-body text-body-sm text-light-error dark:text-dark-error">
        该编号没有对应的真实资料，未通过引用校验。
      </p>
    );
  }
  const meta = [citation.filename, citation.page ? `第 ${citation.page} 页` : "", citation.heading_path]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-gutter-sm">
      <div className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">{meta || citation.id}</div>
      {citation.snippet && (
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {citation.snippet}
        </p>
      )}
      {citation.url && (
        <a
          href={citation.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-label text-label-sm text-light-primary underline underline-offset-2 dark:text-dark-primary"
        >
          <Icon name="open_in_new" size={14} /> 打开来源
        </a>
      )}
    </div>
  );
}

/** 来源页签：有选中引用时显示详情，否则列出本轮所有引用。 */
export default function CitationPanel({ citations, selected, onPick }: Props) {
  if (citations.length === 0 && !selected) {
    return (
      <p className="py-1 font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        本轮回答还没有引用来源。
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-md">
      {selected && <SourceDetail citation={selected} />}
      <div className="flex flex-col">
        {citations.map((citation) => (
          <SelectableRow
            key={citation.id}
            selected={false}
            onSelect={() => onPick?.(citation)}
            className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant py-1.5 text-left last:border-0 dark:border-dark-outline-variant"
          >
            <span className="min-w-0 truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              {citation.filename || citation.url || citation.id}
            </span>
            <span
              className={`shrink-0 font-mono text-mono-sm ${
                citation.valid ? "text-light-outline dark:text-dark-outline" : "text-light-error dark:text-dark-error"
              }`}
            >
              {citation.valid ? citation.id : "无效"}
            </span>
          </SelectableRow>
        ))}
      </div>
    </div>
  );
}
