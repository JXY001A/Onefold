import Button from "../ui/button";
import Icon from "../ui/Icon";
import BrandMark from "../layout/BrandMark";

// 后端推荐接口不可用时的系统能力兜底（正常由 /api/suggestions 动态返回）
const FALLBACK_EXAMPLES = [
  "整理一份带来源引用的行业调研简报",
  "基于我的知识库，生成一份学习路线图",
  "分析上传的数据文件并给出可视化结论",
];

type Props = { onPick?: (text: string) => void; suggestions?: string[] };

/** 空会话引导：优先展示后端按个人记忆/最近活动生成的推荐问题。 */
export default function MessageEmptyState({ onPick, suggestions = [] }: Props) {
  const items = suggestions.length > 0 ? suggestions : FALLBACK_EXAMPLES;
  return (
    <div className="flex flex-col items-center gap-gutter-md py-section text-center">
      <BrandMark className="h-12 w-12" />
      <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
        开始一项研究
      </h2>
      <p className="max-w-[420px] font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        提出一个问题，归一会检索知识库与联网来源，生成带工具痕迹的研究报告。
      </p>
      <div className="mt-gutter-sm flex w-full max-w-[520px] flex-col gap-gutter-sm">
        {items.map((question) => (
          <Button
            key={question}
            variant="secondary"
            onClick={() => onPick?.(question)}
            className="!h-auto w-full !justify-start whitespace-normal px-gutter-md py-gutter-sm text-left font-body text-body-sm text-light-on-surface-variant hover:border-light-primary hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:border-dark-primary dark:hover:text-dark-on-surface"
          >
            <Icon name="arrow_forward" size={15} className="shrink-0 text-light-primary dark:text-dark-primary" />
            {question}
          </Button>
        ))}
      </div>
    </div>
  );
}
