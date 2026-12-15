import Button from "../ui/button";
import Icon from "../ui/Icon";
import BrandMark from "../layout/BrandMark";

const EXAMPLES = [
  "对比混合检索与纯向量检索在中文长文档上的召回率",
  "总结团队公共白皮书的核心结论与风险点",
  "把这份访谈纪要整理成结构化研究笔记",
];

type Props = { onPick?: (text: string) => void };

/** 空会话引导：示例问题点击后回填到输入框。 */
export default function MessageEmptyState({ onPick }: Props) {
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
        {EXAMPLES.map((question) => (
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
