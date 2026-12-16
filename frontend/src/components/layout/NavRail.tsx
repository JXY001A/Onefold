import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { canUseAdmin } from "../../lib/roles";
import { visibleNav } from "../../lib/nav";
import { useWorkspace } from "../../store/workspace";
import Button from "../ui/button";
import Icon from "../ui/Icon";
import Soon from "../ui/Soon";
import Tooltip from "../ui/tooltip";
import BrandMark from "./BrandMark";
import UserMenu from "./UserMenu";

const iconBtn =
  "inline-flex h-9 w-9 items-center justify-center rounded transition-colors duration-state-change";

/** 收起的图标导航栏（60px）：品牌 / 新建 / 检索 / 模块图标 / 身份。 */
export default function NavRail() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const toggleNav = useWorkspace((s) => s.toggleNav);
  const startNew = useWorkspace((s) => s.startNew);
  const running = useWorkspace((s) => s.running);
  const items = visibleNav(me?.role, canUseAdmin(me?.role), me?.capabilities);

  return (
    <aside className="chat-nav flex w-[60px] shrink-0 flex-col items-center justify-between border-r border-light-outline-variant bg-light-surface-container-low py-gutter-md dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
      <div className="flex flex-col items-center gap-gutter-md">
        <div className="flex flex-col items-center gap-gutter-sm">
          <Tooltip content="返回欢迎页" side="right">
            <Link
              to="/"
              aria-label="返回 Onefold 欢迎页"
              className="rounded-sm outline-none transition-opacity hover:opacity-85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary dark:focus-visible:outline-dark-primary"
            >
              <BrandMark />
            </Link>
          </Tooltip>
          <Tooltip content="展开导航" side="right">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleNav}
              aria-label="展开导航"
              className="!h-7 !w-7 text-light-outline dark:text-dark-outline"
            >
              <Icon name="dock_to_left" size={14} />
            </Button>
          </Tooltip>
        </div>

        <Tooltip content={running ? "生成中，稍后可新建研究" : "新建研究"} side="right">
          <Button
            variant="ghost"
            size="icon"
            aria-label="新建研究"
            disabled={running}
            onClick={() => {
              startNew();
              navigate("/chat");
            }}
            className={`!h-9 !w-9 !p-0 ${iconBtn} border border-light-outline-variant bg-light-surface text-light-primary hover:bg-light-surface-container-high dark:border-dark-outline-variant dark:bg-dark-surface dark:text-dark-primary dark:hover:bg-dark-surface-container-high`}
          >
            <Icon name="add" size={18} />
          </Button>
        </Tooltip>

        <Soon tip="快速检索随后开放">
          <span className={`${iconBtn} text-light-on-surface-variant dark:text-dark-on-surface-variant`}>
            <Icon name="search" size={18} />
          </span>
        </Soon>

        <div className="my-1 w-6 border-t border-light-outline-variant dark:border-dark-outline-variant" />

        <nav className="flex flex-col items-center gap-gutter-xs">
          {items.map((n) => (
            <Tooltip key={n.to} content={n.label} side="right">
              <span className="inline-flex">
                <NavLink
                  to={n.to}
                  aria-label={n.label}
                  className={({ isActive }) =>
                    `${iconBtn} ${
                      isActive
                        ? "bg-light-surface-container-high text-light-primary dark:bg-dark-surface-container-high dark:text-dark-primary"
                        : "text-light-on-surface-variant hover:bg-light-surface-container-high dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container-high"
                    }`
                  }
                >
                  <Icon name={n.icon} size={18} />
                </NavLink>
              </span>
            </Tooltip>
          ))}
        </nav>
      </div>

      <div className="flex flex-col items-center gap-gutter-sm">
        <UserMenu rail />
      </div>
    </aside>
  );
}