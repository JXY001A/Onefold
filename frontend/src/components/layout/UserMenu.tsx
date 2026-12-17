import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { logout } from "../../lib/auth";
import { canUseAdmin, ROLE_LABEL } from "../../lib/roles";
import { useInbox } from "../../store/inbox";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import UnreadBadge from "../inbox/UnreadBadge";

const ITEM =
  "flex cursor-pointer select-none items-center justify-between gap-gutter-sm rounded-sm px-gutter-sm py-1.5 font-label text-label-md outline-none data-[highlighted]:bg-light-surface-container-high dark:data-[highlighted]:bg-dark-surface-container-high";
const CONTENT =
  "z-50 min-w-[200px] rounded-md border border-light-outline-variant bg-light-surface p-1 shadow-lg data-[state=open]:animate-menu-in dark:border-dark-outline-variant dark:bg-dark-surface-container";

type Props = { rail?: boolean; compact?: boolean };

/** 头像身份菜单：消息盒子、记忆中心、后台、退出/登录。 */
export default function UserMenu({ rail = false, compact = false }: Props) {
  const { me, loading, setMe } = useAuth();
  const unread = useInbox((state) => state.unread);
  const navigate = useNavigate();

  const initial = (me?.username || me?.email || "访").slice(0, 1).toUpperCase();
  const name = me?.username || me?.email || "游客";
  const role = me ? ROLE_LABEL[me.role] : "";
  const isAdmin = canUseAdmin(me?.role);

  const onLogout = async () => {
    if (!window.confirm("退出登录后将以游客身份继续，确定吗？")) return;
    setMe(await logout());
    window.location.assign("/chat");
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          aria-label="打开用户菜单"
          title={rail ? "打开用户菜单" : undefined}
          className={rail
            ? "!h-9 !w-9 !p-0 rounded-full"
            : "!h-auto w-full !justify-start gap-gutter-sm !px-1 py-1"}
        >
          <span className="relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-light-outline-variant bg-light-surface-container-high font-label text-label-sm text-light-on-surface dark:border-dark-outline-variant dark:bg-dark-surface-container-high dark:text-dark-on-surface">
            {loading ? "…" : initial}
            {unread > 0 && <UnreadBadge count={unread} className="absolute -right-1.5 -top-1.5" />}
          </span>
          {!rail && (
            <>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  {name}
                </span>
                {!compact && (
                  <span className="block font-label text-label-sm text-light-outline dark:text-dark-outline">
                    {role}
                  </span>
                )}
              </span>
              <Icon name="expand_more" size={16} className="shrink-0 text-light-outline dark:text-dark-outline" />
            </>
          )}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={CONTENT} align="end" sideOffset={6}>
          <DropdownMenu.Item className={ITEM} onSelect={() => navigate("/inbox")}>
            <span className="flex items-center gap-2">
              <Icon name="inbox" size={16} />
              消息盒子
            </span>
            <UnreadBadge count={unread} />
          </DropdownMenu.Item>
          <DropdownMenu.Item className={ITEM} onSelect={() => navigate("/memory")}>
            <span className="flex items-center gap-2">
              <Icon name="psychology" size={16} />
              研究记忆
            </span>
          </DropdownMenu.Item>
          {isAdmin && (
            <DropdownMenu.Item className={ITEM} onSelect={() => navigate("/admin")}>
              <span className="flex items-center gap-2">
                <Icon name="admin_panel_settings" size={16} />
                后台管理
              </span>
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Separator className="my-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
          {me?.kind === "user" ? (
            <DropdownMenu.Item className={ITEM} onSelect={() => void onLogout()}>
              <span className="flex items-center gap-2">
                <Icon name="logout" size={16} />
                退出登录
              </span>
            </DropdownMenu.Item>
          ) : (
            <DropdownMenu.Item className={ITEM} onSelect={() => navigate("/login")}>
              <span className="flex items-center gap-2">
                <Icon name="login" size={16} />
                登录 / 注册
              </span>
            </DropdownMenu.Item>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
