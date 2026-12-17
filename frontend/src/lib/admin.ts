/** 后台接口封装：统一带 Cookie、统一解析后端 detail 错误。 */

import { apiErrorText, notifyUnauthorized } from "./http";
import type { Role } from "./roles";

export type AdminUser = {
  id: string;
  username: string;
  email: string | null;
  role: Role;
  status: "active" | "disabled";
  created_at: string | null;
  created_ip: string | null;
  created_location: string | null;
  last_active_at: string | null;
};

export type UsageRow = {
  user_id: string;
  day: string;
  messages: number;
  tokens_in: number;
  tokens_out: number;
  tool_calls: number;
};

export type ActivityGranularity = "day" | "week" | "month";

export type ActivityBucket = {
  key: string;
  label: string;
  start: string;
  end: string;
  active_users: number;
  visits: number;
};

export type ActivityTrend = {
  granularity: ActivityGranularity;
  buckets: ActivityBucket[];
  summary: { active_users: number; visits: number };
};

export type ActivityDetailRow = {
  user_id: string;
  username: string;
  email: string | null;
  visits: number;
  first_active_at: string;
  last_active_at: string;
  duration_s: number;
  ip: string | null;
  location: string;
  device: string | null;
  os: string | null;
  browser: string | null;
  entry_path: string | null;
};

export type AuditLogRow = {
  id: string;
  created_at: string | null;
  action: string;
  actor_id: string | null;
  actor_username: string | null;
  actor_email: string | null;
  target_id: string | null;
  target_username: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
  ip_location: string;
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const data = await res.json().catch(() => null);
  if (res.status === 401) notifyUnauthorized(path);
  if (!res.ok) throw new Error(apiErrorText(data, res.status));
  return data as T;
}

export function fetchUsers(): Promise<AdminUser[]> {
  return call<AdminUser[]>("/api/admin/users");
}

export function changeRole(id: string, role: "member" | "admin"): Promise<unknown> {
  return call(`/api/admin/users/${id}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export function changeStatus(id: string, status: "active" | "disabled"): Promise<unknown> {
  return call(`/api/admin/users/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function fetchUsage(): Promise<UsageRow[]> {
  return call<UsageRow[]>("/api/admin/usage");
}

export function fetchActivityTrend(granularity: ActivityGranularity): Promise<ActivityTrend> {
  return call<ActivityTrend>(`/api/admin/active-users/trend?granularity=${granularity}`);
}

export function fetchActivityDetails(start: string, end: string): Promise<ActivityDetailRow[]> {
  return call<ActivityDetailRow[]>(
    `/api/admin/active-users/details?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`,
  );
}

export function fetchAuditLogs(): Promise<AuditLogRow[]> {
  return call<AuditLogRow[]>("/api/admin/audit-logs?limit=200");
}

/** ISO 时间取日期部分，够后台列表用。 */
export function formatDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "-";
}

/** 后台统一时间展示：本地时区 YYYY-MM-DD HH:mm。 */
export function formatDateTime(iso: string | null): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace("T", " ");
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 秒";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours} 小时 ${minutes} 分`;
  if (minutes > 0) return `${minutes} 分 ${secs} 秒`;
  return `${secs} 秒`;
}
