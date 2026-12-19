import type { Skill } from "../../lib/skills";
import Button from "../ui/button";
import Icon from "../ui/Icon";

type Props = {
  skill: Skill | null;
  /** 可管理 Skill 时在详情底部提供删除入口 */
  onDelete?: (skill: Skill) => void;
  /** 管理员将个人 Skill 上架为公共 */
  onPublish?: (skill: Skill) => void;
  publishing?: boolean;
};

/** 右检查器：设计稿的详情卡片，展示描述、可见性、脚本运行时与沙箱说明。 */
export default function SkillInspector({ skill, onDelete, onPublish, publishing = false }: Props) {
  const trigger = skill ? `@${skill.name}` : "";
  const visibilityText =
    skill?.visibility === "public"
      ? "公共 Skill · 所有用户和游客可选择"
      : "个人 Skill · 仅自己可见、可选择";
  const scriptEnv = !skill
    ? ""
    : !skill.has_script
      ? "未包含脚本"
      : skill.script_runtimes.length
        ? skill.script_runtimes.join(" / ")
        : "含脚本";

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-gutter-sm border-b border-light-outline-variant bg-light-surface-container-low px-gutter-md py-3 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
        <span className="font-label text-label-sm font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
          选中 Skill 详情
        </span>
        {skill && (
          <span
            title={trigger}
            className="max-w-[160px] truncate rounded bg-light-primary-container px-2 py-0.5 font-mono text-label-xs text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
          >
            {trigger}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-gutter-md p-gutter-md">
        {!skill ? (
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            选择一个 Skill，查看描述、脚本与权限。
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-gutter-sm">
                <h2 className="min-w-0 break-all font-mono text-headline-md font-semibold text-light-on-surface dark:text-dark-on-surface">
                  {skill.name}
                </h2>
                <span className="shrink-0 rounded border border-light-outline-variant bg-light-surface-container-low px-2 py-0.5 font-mono text-label-xs text-light-outline dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-outline">
                  {skill.version || "未标注版本"}
                </span>
              </div>
              <p className="font-body text-label-md leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {skill.description || "未填写描述"}
              </p>
            </div>

            <div className="divide-y divide-light-outline-variant overflow-hidden rounded border border-light-outline-variant bg-light-surface-container-low/60 dark:divide-dark-outline-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-low/60">
              <div className="flex items-start justify-between gap-gutter-md px-gutter-md py-3">
                <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">可见性</span>
                <span className="text-right font-body text-label-sm text-light-on-surface dark:text-dark-on-surface">
                  {visibilityText}
                </span>
              </div>
              <div className="flex items-start justify-between gap-gutter-md px-gutter-md py-3">
                <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">脚本环境</span>
                <span className="text-right font-body text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {scriptEnv}
                </span>
              </div>
              <div className="flex items-start justify-between gap-gutter-md px-gutter-md py-3">
                <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">触发方式</span>
                <span className="font-mono text-label-sm text-light-primary dark:text-dark-primary">{trigger}</span>
              </div>
              {skill.unsupported_scripts > 0 && (
                <div className="flex items-start justify-between gap-gutter-md px-gutter-md py-3">
                  <span className="shrink-0 font-label text-label-sm text-light-outline dark:text-dark-outline">兼容性</span>
                  <span className="text-right font-body text-label-sm text-light-error-strong dark:text-dark-error">
                    {skill.unsupported_scripts} 个脚本当前运行时不支持，仅作为只读资源保留。
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-start gap-2 rounded border border-light-outline-variant bg-light-surface-container-low p-3 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
              <Icon name="verified_user" size={16} className="mt-0.5 shrink-0 text-light-primary dark:text-dark-primary" />
              <p className="font-body text-label-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                脚本在隔离沙箱中运行，无网络、非 root、资源受限；执行前请阅读 Skill 说明。
              </p>
            </div>

            {(skill.can_manage || (onPublish && skill.visibility === "personal")) && (
              <div className="flex flex-wrap items-center gap-gutter-sm pt-1">
                {onPublish && skill.visibility === "personal" && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={publishing}
                    onClick={() => onPublish(skill)}
                    className="!h-9 !rounded !px-gutter-md !font-label !text-label-md"
                  >
                    <Icon name="public" size={15} />
                    {publishing ? "上架中…" : "上架为公共"}
                  </Button>
                )}
                {skill.can_manage && onDelete && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onDelete(skill)}
                    className="!h-9 !rounded !px-gutter-md !font-label !text-label-md hover:!border-light-error/50 hover:!text-light-error-strong dark:hover:!border-dark-error/50 dark:hover:!text-dark-error"
                  >
                    <Icon name="delete" size={15} />
                    删除 Skill
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
