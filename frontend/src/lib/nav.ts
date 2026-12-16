import type { Role } from "./roles";

export type NavItem = {
  to: string;
  label: string;
  icon: string;
  adminOnly?: boolean;
  capability?: string;
};

/** 模块导航：与路由对应，图标取设计稿 Material Symbols。 */
export const NAV_ITEMS: NavItem[] = [
  { to: "/chat", label: "研究对话", icon: "chat_bubble_outline" },
  { to: "/lab", label: "Lab", icon: "science", capability: "lab_view_own" },
  { to: "/knowledge", label: "知识库", icon: "auto_stories" },
  { to: "/documents", label: "资料文档", icon: "folder_open" },
  { to: "/memory", label: "研究记忆", icon: "psychology" },
  { to: "/skills", label: "Skill", icon: "extension" },
  { to: "/admin", label: "后台", icon: "admin_panel_settings", adminOnly: true },
];

export function visibleNav(
  role: Role | undefined,
  isAdmin: boolean,
  capabilities: string[] = [],
): NavItem[] {
  return NAV_ITEMS.filter((n) => {
    if (n.adminOnly && !isAdmin) return false;
    if (n.capability && !capabilities.includes(n.capability)) return false;
    return true;
  });
}