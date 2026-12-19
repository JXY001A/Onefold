import { useState } from "react";
import Icon from "../ui/Icon";

/** Skills 导入说明：底部一行摘要，按需展开细节，避免抢占列表空间。 */
export default function SkillImportConstraints() {
  const [open, setOpen] = useState(false);

  return (
    <section aria-label="导入说明" className="border-t border-light-outline-variant pt-gutter-sm dark:border-dark-outline-variant">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <p className="flex items-center gap-1 font-label text-label-sm text-light-outline dark:text-dark-outline">
          <Icon name="info" size={14} />
          导入说明：支持拖拽或选择 .md / .zip 文件，也可从 GitHub 安装；公共 Skill 仅管理员发布。
        </p>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="inline-flex items-center gap-0.5 font-label text-label-sm text-light-primary hover:underline dark:text-dark-primary"
          aria-expanded={open}
        >
          {open ? "收起" : "详情"}
          <Icon name={open ? "expand_less" : "expand_more"} size={14} />
        </button>
      </div>
      {open && (
        <ul className="mt-2 grid gap-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>zip/tar 根目录必须有 SKILL.md；单包 ≤20 MB / 256 文件，描述 ≤500 字。</li>
          <li>个人 Skill 最多 10 个；公共 Skill 仅 admin / superadmin 发布。</li>
          <li>脚本仅支持 Python / bash / Node，在隔离沙箱运行，无网络、不能安装依赖。</li>
        </ul>
      )}
    </section>
  );
}
