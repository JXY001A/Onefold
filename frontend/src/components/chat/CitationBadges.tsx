import type { Citation } from "../../lib/chat";
import Button from "../ui/button";

type Props = {
  citations: Citation[];
  onPick?: (citation: Citation) => void;
};

/** 回答底部的引用角标：只负责选择来源，详情在右侧检查器展示。 */
export default function CitationBadges({ citations, onPick }: Props) {
  if (citations.length === 0) return null;

  return (
    <div className="mt-gutter-sm flex flex-wrap items-center gap-2 border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
      <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">来源</span>
      {citations.map((citation) => (
        <Button
          key={citation.id}
          variant="text"
          size="xs"
          onClick={() => onPick?.(citation)}
          title={citation.valid ? citation.filename || citation.id : "引用了不存在的来源"}
          className={`max-w-[240px] truncate rounded-md border px-2 py-0.5 font-mono text-mono-sm transition-colors ${
            citation.valid
              ? "border-light-outline-variant text-light-primary hover:border-light-primary dark:border-dark-outline-variant dark:text-dark-primary dark:hover:border-dark-primary"
              : "border-light-error/40 text-light-error dark:border-dark-error/40 dark:text-dark-error"
          }`}
        >
          {citation.id}
          {citation.valid && citation.filename ? ` · ${citation.filename}` : ""}
          {citation.valid && citation.page ? ` p.${citation.page}` : ""}
          {!citation.valid ? " · 无效" : ""}
        </Button>
      ))}
    </div>
  );
}
