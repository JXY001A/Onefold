import { useCallback, useEffect, useMemo, useState } from "react";
import ActivityPanel from "../components/admin/ActivityPanel";
import AuditTable from "../components/admin/AuditTable";
import NoAccess from "../components/admin/NoAccess";
import StatCard from "../components/admin/StatCard";
import UsageTable from "../components/admin/UsageTable";
import UserTable from "../components/admin/UserTable";
import PageWorkspace from "../components/pages/PageWorkspace";
import ListSkeleton from "../components/ui/list-skeleton";
import Icon from "../components/ui/Icon";
import Pagination from "../components/ui/pagination";
import SelectField from "../components/ui/select";
import { TextInput } from "../components/ui/form";
import { PageHeader, Tabs } from "../components/ui/kit";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import {
  changeRole,
  changeStatus,
  fetchAuditLogs,
  fetchUsage,
  fetchUsers,
  type AdminUser,
  type AuditLogRow,
  type UsageRow,
} from "../lib/admin";
import { canManageUsers, canUseAdmin, ROLE_LABEL, type Role } from "../lib/roles";

type Tab = "users" | "activity" | "usage" | "audit";
type RoleFilter = "all" | Exclude<Role, "guest">;

const TABS: { key: Tab; label: string }[] = [
  { key: "users", label: "用户" },
  { key: "activity", label: "活跃统计" },
  { key: "usage", label: "用量" },
  { key: "audit", label: "审计" },
];

const ROLE_FILTER_OPTIONS: { value: RoleFilter; label: string }[] = [
  { value: "all", label: "全部角色" },
  { value: "member", label: ROLE_LABEL.member },
  { value: "admin", label: ROLE_LABEL.admin },
  { value: "superadmin", label: ROLE_LABEL.superadmin },
];

/** 后台：先按角色守卫，再按标签页展示；写操作只有超管能点。 */
export default function Admin() {
  const { me, loading } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("users");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [audit, setAudit] = useState<AuditLogRow[]>([]);
  const [userQuery, setUserQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [usagePage, setUsagePage] = useState(1);
  const [usagePageSize, setUsagePageSize] = useState(10);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(10);
  const [busy, setBusy] = useState(false);

  const allowed = canUseAdmin(me?.role);
  const canManage = canManageUsers(me?.role);

  const reload = useCallback(async () => {
    const [u, g, a] = await Promise.all([fetchUsers(), fetchUsage(), fetchAuditLogs()]);
    setUsers(u);
    setUsage(g);
    setAudit(a);
  }, []);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    reload().catch((e) => {
      if (!cancelled) toast.push("error", (e as Error).message);
    });
    return () => {
      cancelled = true;
    };
  }, [allowed, reload, toast]);

  useEffect(() => {
    setUserPage(1);
  }, [userQuery, roleFilter]);

  const filteredUsers = useMemo(() => {
    const keyword = userQuery.trim().toLowerCase();
    return users.filter((user) => {
      if (roleFilter !== "all" && user.role !== roleFilter) return false;
      if (!keyword) return true;
      return [user.username, user.email ?? "", user.created_ip ?? "", user.created_location ?? ""].some((value) =>
        value.toLowerCase().includes(keyword),
      );
    });
  }, [users, userQuery, roleFilter]);

  const userSummary = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return {
      total: users.length,
      active: users.filter((user) => user.status === "active").length,
      admins: users.filter((user) => user.role === "admin" || user.role === "superadmin").length,
      activeToday: users.filter((user) => user.last_active_at && new Date(user.last_active_at).getTime() >= todayStart).length,
    };
  }, [users]);

  const sortedUsage = useMemo(
    () => [...usage].sort((a, b) => b.day.localeCompare(a.day) || a.user_id.localeCompare(b.user_id)),
    [usage],
  );
  const usageSummary = useMemo(
    () =>
      usage.reduce(
        (acc, row) => ({
          messages: acc.messages + row.messages,
          tokensIn: acc.tokensIn + row.tokens_in,
          tokensOut: acc.tokensOut + row.tokens_out,
          toolCalls: acc.toolCalls + row.tool_calls,
        }),
        { messages: 0, tokensIn: 0, tokensOut: 0, toolCalls: 0 },
      ),
    [usage],
  );

  const auditSummary = useMemo(() => {
    const roleChanges = audit.filter((row) => row.action === "role_change").length;
    const statusChanges = audit.filter((row) => row.action === "status_change").length;
    return { total: audit.length, roleChanges, statusChanges, other: audit.length - roleChanges - statusChanges };
  }, [audit]);

  const safeUserPage = Math.min(Math.max(1, userPage), Math.max(1, Math.ceil(filteredUsers.length / userPageSize)));
  const pagedUsers = filteredUsers.slice((safeUserPage - 1) * userPageSize, safeUserPage * userPageSize);
  const safeUsagePage = Math.min(Math.max(1, usagePage), Math.max(1, Math.ceil(sortedUsage.length / usagePageSize)));
  const pagedUsage = sortedUsage.slice((safeUsagePage - 1) * usagePageSize, safeUsagePage * usagePageSize);
  const safeAuditPage = Math.min(Math.max(1, auditPage), Math.max(1, Math.ceil(audit.length / auditPageSize)));
  const pagedAudit = audit.slice((safeAuditPage - 1) * auditPageSize, safeAuditPage * auditPageSize);

  /** 统一「请求 → 提示 → 重新加载」，busy 期间禁用按钮防连点 */
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e) {
      toast.push("error", (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageWorkspace width="wide" fill>
      <div className="flex flex-col gap-gutter-lg lg:min-h-0 lg:flex-1">
        <div className="shrink-0">
          <PageHeader
            title="后台"
            desc="管理团队成员与角色权限，查看活跃趋势、模型用量与审计记录。"
            actions={
              allowed ? (
                <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                  {canManage ? "超管：可改角色与停用账号" : "管理员：只读"}
                </span>
              ) : undefined
            }
          />
        </div>

        {loading && <ListSkeleton rows={6} />}
        {!loading && !allowed && <NoAccess role={me?.role} />}

        {!loading && allowed && (
          <>
            <div className="shrink-0">
              <Tabs tabs={TABS} active={tab} onChange={(k) => setTab(k as Tab)} />
            </div>

            {tab === "users" && (
              <div className="flex min-h-0 flex-1 flex-col gap-gutter-md">
                <div className="grid shrink-0 gap-gutter-sm sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard label="总用户" value={userSummary.total} suffix="人" />
                  <StatCard label="正常账号" value={userSummary.active} suffix="人" />
                  <StatCard label="管理员" value={userSummary.admins} suffix="人" hint="含超管" />
                  <StatCard label="今日活跃" value={userSummary.activeToday} suffix="人" />
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-gutter-sm">
                  <div className="relative min-w-[200px] max-w-sm flex-1">
                    <Icon
                      name="search"
                      size={15}
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-light-outline dark:text-dark-outline"
                    />
                    <TextInput
                      value={userQuery}
                      onChange={(event) => setUserQuery(event.target.value)}
                      placeholder="搜索用户名、邮箱或 IP…"
                      aria-label="搜索用户"
                      type="search"
                      className="!h-8 !pl-8 !pr-3 !text-label-sm"
                    />
                  </div>
                  <SelectField
                    label="角色筛选"
                    value={roleFilter}
                    options={ROLE_FILTER_OPTIONS}
                    onChange={(value) => setRoleFilter(value as RoleFilter)}
                    className="!h-8 min-w-[120px] !py-0 !text-label-sm"
                  />
                  <span className="font-label text-label-sm text-light-outline dark:text-dark-outline">
                    筛选结果 {filteredUsers.length} 位用户
                  </span>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                  <UserTable
                    users={pagedUsers}
                    canManage={canManage}
                    busy={busy}
                    onRole={(id, role) => void run(() => changeRole(id, role))}
                    onStatus={(id, status) => void run(() => changeStatus(id, status))}
                  />
                </div>
                <div className="shrink-0">
                  <Pagination
                    page={safeUserPage}
                    pageSize={userPageSize}
                    total={filteredUsers.length}
                    onPageChange={setUserPage}
                    onPageSizeChange={setUserPageSize}
                    unit="位用户"
                  />
                </div>
              </div>
            )}

            {tab === "activity" && (
              <div className="flex min-h-0 flex-col lg:flex-1">
                <ActivityPanel />
              </div>
            )}

            {tab === "usage" && (
              <div className="flex min-h-0 flex-1 flex-col gap-gutter-md">
                <div className="grid shrink-0 gap-gutter-sm sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard label="总消息数" value={usageSummary.messages.toLocaleString("zh-CN")} suffix="条" />
                  <StatCard label="输入 Token" value={usageSummary.tokensIn.toLocaleString("zh-CN")} />
                  <StatCard label="输出 Token" value={usageSummary.tokensOut.toLocaleString("zh-CN")} />
                  <StatCard label="工具调用" value={usageSummary.toolCalls.toLocaleString("zh-CN")} suffix="次" />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                  <UsageTable rows={pagedUsage} users={users} />
                </div>
                <div className="shrink-0">
                  <Pagination
                    page={safeUsagePage}
                    pageSize={usagePageSize}
                    total={sortedUsage.length}
                    onPageChange={setUsagePage}
                    onPageSizeChange={setUsagePageSize}
                    unit="条用量"
                  />
                </div>
              </div>
            )}

            {tab === "audit" && (
              <div className="flex min-h-0 flex-1 flex-col gap-gutter-md">
                <div className="grid shrink-0 gap-gutter-sm sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard label="审计记录" value={auditSummary.total} suffix="条" hint="最近 200 条" />
                  <StatCard label="角色变更" value={auditSummary.roleChanges} suffix="次" />
                  <StatCard label="账号启停" value={auditSummary.statusChanges} suffix="次" />
                  <StatCard label="其他操作" value={auditSummary.other} suffix="次" />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                  <AuditTable rows={pagedAudit} />
                </div>
                <div className="shrink-0">
                  <Pagination
                    page={safeAuditPage}
                    pageSize={auditPageSize}
                    total={audit.length}
                    onPageChange={setAuditPage}
                    onPageSizeChange={setAuditPageSize}
                    unit="条记录"
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </PageWorkspace>
  );
}
