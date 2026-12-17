export type NavItem = {
  to: string;
  label: string;
  icon: string;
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
];

export function visibleNav(capabilities: string[] = []): NavItem[] {
  return NAV_ITEMS.filter((n) => !n.capability || capabilities.includes(n.capability));
}