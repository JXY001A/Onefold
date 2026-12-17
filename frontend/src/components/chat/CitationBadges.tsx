import { Link } from "react-router-dom";
import type { Citation } from "../../lib/chat";

type Props = {
  citations: Citation[];
};

/** 回答底部的引用角标：展示来源标识；详细来源可在正文中查看。 */
export default function CitationBadges({ citations }: Props) {
  if (citations.length === 0) return null;

  return (
    <div className="mt-gutter-sm flex flex-wrap items-center gap-2 border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
      <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">来源</span>
      {citations.map((citation) => {
        const label = `${citation.id}${citation.valid && citation.filename ? ` · ${citation.filename}` : ""}${
          citation.valid && citation.page ? ` p.${citation.page}` : ""
        }${!citation.valid ? " · 无效" : ""}`;
        const tone = `max-w-[240px] truncate rounded-md border px-2 py-0.5 font-mono text-mono-sm ${
          citation.valid
            ? "border-light-outline-variant text-light-primary dark:border-dark-outline-variant dark:text-dark-primary"
            : "border-light-error/40 text-light-error-strong dark:border-dark-error/40 dark:text-dark-error"
        }`;
        if (citation.valid && citation.kind === "knowledge_page" && citation.page_id) {
          const target = citation.scope === "public"
            ? `/knowledge?scope=public&page=${citation.page_id}${citation.section_anchor ? `&anchor=${encodeURIComponent(citation.section_anchor)}` : ""}`
            : `/knowledge?page=${citation.page_id}`;
          return (
            <Link
              key={citation.id}
              to={target}
              title={citation.section_anchor ? `知识页 · ${citation.section_anchor}` : "打开引用的知识页"}
              className={`${tone} hover:underline`}
            >
              {label}
            </Link>
          );
        }
        return (
          <span key={citation.id} title={citation.valid ? citation.filename || citation.id : "引用了不存在的来源"} className={tone}>
            {label}
          </span>
        );
      })}
    </div>
  );
}
