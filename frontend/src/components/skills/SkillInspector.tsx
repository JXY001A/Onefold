import type { Skill } from "../../lib/skills";
import { Badge } from "../ui/kit";

/** 右检查器：真实描述、可见性、脚本运行时与管理边界。 */
export default function SkillInspector({ skill }: { skill: Skill | null }) {
  return (
    <div className="flex flex-col gap-gutter-md p-gutter-md">
      <h2 className="font-label text-label-sm text-light-outline dark:text-dark-outline">选中 Skill</h2>

      {!skill ? (
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          选择一个 Skill，查看描述、脚本与权限。
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-gutter-sm">
              <h3 className="min-w-0 break-all font-mono text-title-md text-light-on-surface dark:text-dark-on-surface">
                {skill.name}
              </h3>
              <Badge>{skill.version || "未标注版本"}</Badge>
            </div>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {skill.description || "未填写描述"}
            </p>
          </div>

          <section className="flex flex-col gap-2 border-t border-light-outline-variant pt-gutter-md dark:border-dark-outline-variant">
            <h3 className="font-label text-label-sm text-light-outline dark:text-dark-outline">可见性</h3>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {skill.visibility === "public"
                ? "公共 Skill：所有登录用户和游客都可选择；仅管理员可发布和管理。"
                : "个人 Skill：只有你自己可见、可选择。"}
            </p>
          </section>

          <section className="flex flex-col gap-2 border-t border-light-outline-variant pt-gutter-md dark:border-dark-outline-variant">
            <h3 className="font-label text-label-sm text-light-outline dark:text-dark-outline">脚本</h3>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {skill.has_script
                ? `可执行运行时：${skill.script_runtimes.join(" / ") || "无"}`
                : "未包含脚本。"}
            </p>
            {skill.unsupported_scripts > 0 && (
              <p className="font-label text-label-sm text-light-error dark:text-dark-error">
                {skill.unsupported_scripts} 个脚本当前运行时不支持，仅作为只读资源保留。
              </p>
            )}
          </section>

          <p className="border-t border-light-outline-variant pt-gutter-md font-label text-label-sm text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
            脚本在隔离沙箱中运行，无网络、非 root、资源受限；执行前请阅读 Skill 说明。
          </p>
        </>
      )}
    </div>
  );
}
