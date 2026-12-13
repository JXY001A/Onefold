import UserMenu from "./UserMenu";

/** 左导航底部：头像菜单（消息盒子 / 记忆 / 退出）。 */
export default function NavUser({ compact = false }: { compact?: boolean }) {
  return (
    <div className="border-t border-light-outline-variant p-gutter-md dark:border-dark-outline-variant">
      <UserMenu compact={compact} />
    </div>
  );
}
