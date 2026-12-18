import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useToast } from "../../context/ToastContext";
import { formatTime, type Conversation } from "../../lib/chat";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import SelectableRow from "../ui/selectable-row";
import ConversationDeleteDialog from "../chat/ConversationDeleteDialog";

/** 自然周（周一开始）：今天 / 本周 / 更早。 */
function groupOf(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "更早";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const mondayOffset = (now.getDay() + 6) % 7;
  const startWeek = startToday - mondayOffset * 86400000;
  const t = d.getTime();
  if (t >= startToday) return "今天";
  if (t >= startWeek) return "本周";
  return "更早";
}

const ORDER = ["今天", "本周", "更早"];

/** 左导航会话列表：自然周分组 + 当前会话高亮 + 删除入口。 */
export default function ConversationGroups({ compact = false }: { compact?: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const conversations = useWorkspace((s) => s.conversations);
  const activeId = useWorkspace((s) => s.activeId);
  const running = useWorkspace((s) => s.running);
  const open = useWorkspace((s) => s.open);
  const removeConversation = useWorkspace((s) => s.removeConversation);
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const groups = ORDER.map((label) => ({
    label,
    items: conversations.filter((c) => groupOf(c.updatedAt) === label),
  })).filter((g) => g.items.length > 0);

  const select = (c: Conversation) => {
    void open(c.id);
    navigate("/chat");
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await removeConversation(pendingDelete.id);
      setPendingDelete(null);
      toast.push("success", "会话已删除");
    } catch (exc) {
      toast.push("error", (exc as Error).message);
    } finally {
      setDeleting(false);
    }
  };

  if (conversations.length === 0) {
    return <p className="px-gutter-sm py-gutter-sm font-label text-label-sm text-light-outline dark:text-dark-outline">还没有历史会话（近 20 天）</p>;
  }

  return (
    <>
      <div className="flex flex-col gap-gutter-md">
        {groups.map((g) => (
          <div key={g.label} className="flex flex-col gap-0.5">
            <span className="px-gutter-sm pb-1 font-label text-label-sm text-light-outline dark:text-dark-outline">{g.label}</span>
            {g.items.map((c) => {
              const active = c.id === activeId;
              return (
                <div key={c.id} className="group relative">
                  <SelectableRow
                    selected={active}
                    disabled={running && !active}
                    onSelect={() => select(c)}
                    className={`${active ? "border-light-outline-variant bg-light-surface dark:border-transparent dark:bg-dark-surface-container" : "border-transparent hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high"} flex w-full items-center justify-between gap-1 rounded border px-gutter-sm py-1.5 pr-8 text-left transition-colors duration-state-change`}
                    title={running && active ? "生成中，点击返回对话" : c.title}
                  >
                    <span className="flex min-w-0 items-center gap-1">
                      {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-light-primary dark:bg-dark-primary" />}
                      <span className={`min-w-0 truncate font-label text-label-md ${active ? "pl-1 text-light-on-surface dark:text-dark-on-surface" : "pl-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant"}`}>
                        {c.title}
                      </span>
                    </span>
                    {!compact && <span className="shrink-0 font-mono text-mono-sm tabular-nums text-light-outline dark:text-dark-outline">{formatTime(c.updatedAt)}</span>}
                  </SelectableRow>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={running}
                    aria-label={`删除会话 ${c.title}`}
                    title={running ? "当前轮次运行中，停止后可删除" : "删除会话"}
                    onClick={(event) => {
                      event.stopPropagation();
                      setPendingDelete(c);
                    }}
                    className="absolute right-1 top-1/2 !h-6 !w-6 -translate-y-1/2 text-light-outline opacity-100 transition-opacity hover:text-light-error-strong focus-visible:opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 dark:text-dark-outline dark:hover:text-dark-error"
                  >
                    <Icon name="delete" size={14} />
                  </Button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {pendingDelete && (
        <ConversationDeleteDialog
          title={pendingDelete.title}
          busy={deleting}
          onCancel={() => {
            if (!deleting) setPendingDelete(null);
          }}
          onConfirm={() => void confirmDelete()}
        />
      )}
    </>
  );
}
