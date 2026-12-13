import Icon from "../ui/Icon";

export type MemoryStatsData = {
  total: number;
  cards: number;
  notes: number;
  usage: number;
};

/** 记忆统计概览：全部字段均来自后端真实数据。 */
export default function MemoryStats({ stats }: { stats: MemoryStatsData }) {
  const cards = [
    {
      label: "全部记忆",
      value: stats.total,
      tone: "text-dark-on-surface",
      box: "bg-dark-surface-container text-dark-on-surface-variant",
      icon: "database",
    },
    {
      label: "卡片记忆",
      value: stats.cards,
      tone: "text-dark-primary",
      box: "bg-dark-primary-container text-dark-primary",
      icon: "dashboard",
    },
    {
      label: "笔记记忆",
      value: stats.notes,
      tone: "text-dark-on-surface",
      box: "bg-dark-surface-container text-dark-on-surface-variant",
      icon: "sticky_note",
    },
    {
      label: "累计被采用",
      value: stats.usage,
      tone: "text-dark-success",
      box: "bg-dark-primary-container text-dark-success",
      icon: "check_circle",
    },
  ];

  return (
    <section aria-label="记忆统计概览" className="grid grid-cols-2 items-stretch gap-gutter-md lg:grid-cols-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="flex h-full items-center justify-between gap-gutter-sm rounded border border-dark-outline-variant bg-dark-surface px-gutter-md py-gutter-sm"
        >
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-dark-on-surface-variant">{card.label}</span>
            <span className={`font-headline text-headline-lg tabular-nums ${card.tone}`}>{card.value}</span>
          </div>
          <span className={`flex h-8 w-8 items-center justify-center rounded-sm ${card.box}`}>
            <Icon name={card.icon} size={18} />
          </span>
        </div>
      ))}
    </section>
  );
}
