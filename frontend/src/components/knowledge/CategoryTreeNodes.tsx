import type { KnowledgeCategory } from "../../lib/knowledge";
import Icon from "../ui/Icon";

type Props = {
  nodes: KnowledgeCategory[];
  value: string | null;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onChoose: (id: string | null) => void;
  onCreateChild: (id: string) => void;
  depth?: number;
};

/** 分类级联树节点：父节点可展开，点击名称选中，一级分类右侧可新建子分类。 */
export default function CategoryTreeNodes({
  nodes,
  value,
  expanded,
  onToggle,
  onChoose,
  onCreateChild,
  depth = 0,
}: Props) {
  return (
    <>
      {nodes.map((cat) => {
        const active = value === cat.id;
        const children = cat.children ?? [];
        const hasChildren = children.length > 0;
        const isExpanded = expanded.has(cat.id);
        const rowClass = `flex min-w-0 flex-1 items-center justify-between gap-2 rounded-sm px-1.5 py-1.5 text-left font-label text-label-sm ${
          active
            ? "text-light-primary dark:text-dark-primary"
            : "text-light-on-surface hover:bg-light-surface-container-high dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
        }`;
        return (
          <div key={cat.id}>
            <div className="flex items-center gap-0.5" style={{ paddingLeft: depth * 16 }}>
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={isExpanded ? `收起 ${cat.name}` : `展开 ${cat.name}`}
                  onClick={() => onToggle(cat.id)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high dark:text-dark-outline dark:hover:bg-dark-surface-container-high"
                >
                  <Icon name={isExpanded ? "expand_more" : "chevron_right"} size={15} />
                </button>
              ) : (
                <span className="h-6 w-6 shrink-0" />
              )}
              <button
                type="button"
                role="treeitem"
                aria-selected={active}
                onClick={() => onChoose(cat.id)}
                className={rowClass}
              >
                <span className="min-w-0 truncate">{cat.name}</span>
                {active && <Icon name="check" size={14} className="shrink-0" />}
              </button>
              {depth === 0 && (
                <button
                  type="button"
                  aria-label={`在 ${cat.name} 下新建子分类`}
                  title="新建子分类"
                  onClick={() => onCreateChild(cat.id)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-light-outline hover:bg-light-surface-container-high hover:text-light-primary dark:text-dark-outline dark:hover:bg-dark-surface-container-high dark:hover:text-dark-primary"
                >
                  <Icon name="add" size={14} />
                </button>
              )}
            </div>
            {hasChildren && isExpanded && (
              <CategoryTreeNodes
                nodes={children}
                value={value}
                expanded={expanded}
                onToggle={onToggle}
                onChoose={onChoose}
                onCreateChild={onCreateChild}
                depth={depth + 1}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
