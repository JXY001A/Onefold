import { useState } from "react";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import BrandMark from "../layout/BrandMark";

// 后端推荐接口不可用时的系统能力兜底（正常由 /api/suggestions 动态返回）
const FALLBACK_EXAMPLES = [
  "用带事件标注的趋势图复盘近一个月黄金走势与关键拐点",
  "把「贝叶斯定理」做成一个可交互的单文件 HTML 知识页",
  "联网检索本周 AI Agent 领域的重要进展，整理成带来源链接的简报",
  "用 Python 跑一组数据对比两种方案，并画出柱状图与结论",
  "把这次讨论整理成 Markdown 知识页草稿，补上速查表和目录",
  "画一张多方案能力对比雷达图，并解释各项得分差异",
];

type Props = { onPick?: (text: string) => void; suggestions?: string[] };

/** 空会话引导：优先展示后端按个人记忆/最近活动生成的推荐问题。 */
export default function MessageEmptyState({ onPick, suggestions = [] }: Props) {
  // 接口不可用时也从能力池随机取 3 条，避免每次加载都完全一样
  const [fallback] = useState(() =>
    [...FALLBACK_EXAMPLES].sort(() => Math.random() - 0.5).slice(0, 3),
  );
  const items = suggestions.length > 0 ? suggestions : fallback;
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
