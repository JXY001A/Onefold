import { Card } from "../../ui/kit";
import BrandMark from "../../layout/BrandMark";
import Icon from "../../ui/Icon";
import ContextEmptyPreview from "./ContextEmptyPreview";

function FeatureTag({ label }: { label: string }) {
  return (
    <span className="rounded-full border border-light-outline-variant px-2 py-0.5 font-label text-label-sm text-light-outline dark:border-dark-outline-variant dark:text-dark-outline">
      {label}
    </span>
  );
}

/** 新会话空态：蓝图纹理引导 + 未来三卡幽灵预览，提示发起会话后生成洞察。 */
export default function ContextEmptyState() {
  return (
    <div className="flex flex-col gap-gutter-md">
      <Card className="context-blueprint overflow-hidden p-gutter-lg">
      <div className="relative z-10 flex flex-col items-center gap-gutter-sm py-gutter-sm text-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-light-primary-container text-light-primary dark:bg-dark-primary-container dark:text-dark-primary">
          <Icon name="insights" size={20} />
        </span>
        <h3 className="font-label text-label-md font-semibold text-light-on-surface dark:text-dark-on-surface">
          发起对话后查看上下文洞察
        </h3>
        <p className="max-w-[280px] font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          完成第一轮对话后，这里会展示窗口占用、轮次时间线与可回源的内容明细。
        </p>
        <div className="flex flex-wrap justify-center gap-gutter-xs">
          <FeatureTag label="窗口占用" />
          <FeatureTag label="轮次时间线" />
          <FeatureTag label="内容回源" />
        </div>
        <p className="mt-gutter-xs flex items-center gap-1.5 font-label text-label-sm text-light-primary dark:text-dark-primary">
          <Icon name="keyboard_return" size={14} />
          在下方输入问题，开始第一轮研究
        </p>
      </div>
        <span aria-hidden="true" className="pointer-events-none absolute -right-3 -top-3 opacity-[0.06]">
          <BrandMark className="h-24 w-24" />
        </span>
      </Card>
      <ContextEmptyPreview />
    </div>
  );
}
