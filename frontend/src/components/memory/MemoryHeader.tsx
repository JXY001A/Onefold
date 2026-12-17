import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useToast } from "../../context/ToastContext";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import Switch from "../ui/switch";

type Props = {
  enabled: boolean;
  onToggleGlobal: () => void;
  /** 打开「清空全部记忆」确认弹窗（真实删除由页面执行） */
  onClearAll: () => void;
};

const menuItemCls =
  "flex w-full cursor-pointer select-none items-center gap-gutter-sm rounded-sm px-gutter-md py-gutter-sm font-label text-label-md outline-none transition-colors data-[highlighted]:bg-light-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high";

/** 记忆中心头部：标题/状态徽标/全局开关/新增/更多操作。
 * 全局开关为真实能力；新增记忆与导出无后端接口，按口径提示「敬请期待」。
 * 「更多操作」下拉为 Radix DropdownMenu：外点关闭、Esc、方向键导航、焦点回归触发器。 */
export default function MemoryHeader({ enabled, onToggleGlobal, onClearAll }: Props) {
  const toast = useToast();
  const comingSoon = (what: string) => toast.push("success", `${what}功能敬请期待`);

  return (
    <header className="flex flex-col gap-gutter-md border-b border-light-outline-variant pb-gutter-md dark:border-dark-outline-variant lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-col gap-gutter-xs">
        <div className="flex items-center gap-gutter-sm">
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">记忆中心</h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-gutter-sm py-0.5 font-label text-label-sm ${
              enabled
                ? "bg-light-primary-container text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container"
                : "bg-light-surface-container text-light-outline dark:bg-dark-surface-container dark:text-dark-outline"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${enabled ? "bg-light-success dark:bg-dark-success" : "bg-light-outline dark:bg-dark-outline"}`} />
            {enabled ? "记忆已开启" : "记忆已关闭"}
          </span>
        </div>
        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          管理 AI 对你的了解，控制哪些信息可以参与后续对话。
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-gutter-sm">
        <div className="flex items-center gap-gutter-sm rounded border border-light-outline-variant bg-light-surface px-gutter-md py-gutter-sm dark:border-dark-outline-variant dark:bg-dark-surface">
          <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
            {enabled ? "记忆已开启" : "记忆已关闭"}
          </span>
          <Switch checked={enabled} onCheckedChange={() => onToggleGlobal()} label="全局记忆开关" />
        </div>

        <Button size="sm" className="py-gutter-sm" onClick={() => comingSoon("新增记忆")}>
          <Icon name="add" size={18} />
          <span>新增记忆</span>
        </Button>

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button
              variant="secondary"
              size="sm"
              className="py-gutter-sm data-[state=open]:bg-light-surface-container dark:data-[state=open]:bg-dark-surface-container"
            >
              <Icon name="more_horiz" size={18} />
              <span>更多操作</span>
            </Button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={4}
              className="z-30 w-44 data-[state=open]:animate-menu-in rounded border border-light-outline-variant bg-light-surface-container p-gutter-xs dark:border-dark-outline-variant dark:bg-dark-surface-container"
            >
              <DropdownMenu.Item onSelect={() => comingSoon("导出记忆")} className={`${menuItemCls} text-light-on-surface dark:text-dark-on-surface`}>
                <Icon name="download" size={18} className="text-light-on-surface-variant dark:text-dark-on-surface-variant" />
                <span>导出记忆</span>
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-gutter-xs h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
              <DropdownMenu.Item onSelect={onClearAll} className={`${menuItemCls} text-light-error-strong dark:text-dark-error`}>
                <Icon name="delete_sweep" size={18} />
                <span>清空全部记忆</span>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </header>
  );
}
