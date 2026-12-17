import ThemeSwitcher from "./ThemeSwitcher";
import UserMenu from "./UserMenu";

/** 左导航底部：头像菜单（消息盒子 / 记忆 / 退出）+ 贴底主题工具栏。 */
export default function NavUser({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex flex-col border-t border-light-outline-variant dark:border-dark-outline-variant">
      <div className="p-gutter-md pb-2">
        <UserMenu compact={compact} />
      </div>
      <ThemeSwitcher />
    </div>
  );
}
