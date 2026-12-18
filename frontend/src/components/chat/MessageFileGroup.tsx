import { useState } from "react";
import type { FileRef } from "../../lib/files";
import { fileSize, previewKindLabel } from "../../lib/files";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import MessageFileCard from "./MessageFileCard";

/** 消息内输出文件汇总：超过两个文件时默认收起，避免文件卡铺满消息流。 */
export default function MessageFileGroup({ files }: { files: FileRef[] }) {
  const [expanded, setExpanded] = useState(false);

  if (files.length <= 2) {
    return (
      <div className="flex flex-col gap-gutter-sm">
        {files.map((file, index) => (
          <MessageFileCard key={`${file.id}-${index}`} file={file} />
        ))}
      </div>
    );
  }

  const totalSize = files.reduce((sum, file) => sum + (file.size || 0), 0);
  const kindCounts = new Map<string, number>();
  files.forEach((file) => {
    const label = previewKindLabel(file);
    kindCounts.set(label, (kindCounts.get(label) ?? 0) + 1);
  });
  const kindSummary = Array.from(kindCounts.entries())
    .map(([label, count]) => (count > 1 ? `${label} ×${count}` : label))
    .join(" / ");
  const previewNames = files
    .slice(0, 2)
    .map((file) => file.name)
    .join("、");

  return (
    <div className="rounded-md border border-light-outline-variant bg-light-surface-container-low p-2.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-light-surface-container-high text-light-primary dark:bg-dark-surface-container-high dark:text-dark-primary">
          <Icon name="folder_open" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            输出文件 · 共 {files.length} 个
          </p>
          <p className="truncate font-mono text-mono-sm text-light-outline dark:text-dark-outline">
            {kindSummary} · {fileSize(totalSize)}
            {previewNames ? ` · ${previewNames} 等` : ""}
          </p>
        </div>
        <Button
          variant="secondary"
          size="xs"
          className="shrink-0"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          <Icon name={expanded ? "expand_less" : "expand_more"} size={14} />
          {expanded ? "收起" : "展开全部"}
        </Button>
      </div>
      {expanded && (
        <div className="mt-2 flex flex-col gap-1.5 border-t border-light-outline-variant pt-2 dark:border-dark-outline-variant">
          {files.map((file, index) => (
            <MessageFileCard key={`${file.id}-${index}`} file={file} />
          ))}
        </div>
      )}
    </div>
  );
}
