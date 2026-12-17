import { formatDateTime, type AuditLogRow } from "../../lib/admin";
import { ROLE_LABEL, type Role } from "../../lib/roles";
import { EmptyText } from "../ui/kit";
import { TableShell, Td, Th, THead } from "../ui/table";

const ACTION_LABEL: Record<string, string> = {
  role_change: "角色变更",
  status_change: "账号启停",
  publish_public_knowledge_page: "发布公共知识页",
  unpublish_public_knowledge_page: "下架公共知识页",
  update_public_knowledge_page: "更新公共知识页",
};

function statusLabel(value: string): string {
  if (value === "active") return "正常";
  if (value === "disabled") return "已停用";
  return value;
}

function detailText(row: AuditLogRow): string {
  const detail = row.detail ?? {};
  const from = typeof detail.from === "string" ? detail.from : "";
  const to = typeof detail.to === "string" ? detail.to : "";
  if (row.action === "role_change") {
    return `${ROLE_LABEL[from as Role] ?? from} → ${ROLE_LABEL[to as Role] ?? to}`;
  }
  if (row.action === "status_change") {
    return `${statusLabel(from)} → ${statusLabel(to)}`;
  }
  return Object.keys(detail).length > 0 ? JSON.stringify(detail) : "—";
}

/** 审计日志：角色变更、账号启停等后台敏感操作。 */
export default function AuditTable({ rows }: { rows: AuditLogRow[] }) {
  return (
    <TableShell>
      <THead>
        <tr>
          <Th>时间</Th>
          <Th>操作人</Th>
          <Th>动作</Th>
          <Th>对象</Th>
          <Th>详情</Th>
          <Th>IP / 归属地</Th>
        </tr>
      </THead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <Td className="whitespace-nowrap text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {formatDateTime(row.created_at)}
            </Td>
            <Td>
              <div className="flex flex-col gap-0.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  {row.actor_username ?? row.actor_email ?? row.actor_id ?? "—"}
                </span>
                {row.actor_email && row.actor_username && (
                  <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">{row.actor_email}</span>
                )}
              </div>
            </Td>
            <Td className="whitespace-nowrap">{ACTION_LABEL[row.action] ?? row.action}</Td>
            <Td className="whitespace-nowrap">
              {row.target_username ?? row.target_id ?? "—"}
            </Td>
            <Td className="max-w-[320px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <span className="line-clamp-2 break-all" title={detailText(row)}>{detailText(row)}</span>
            </Td>
            <Td>
              {row.ip ? (
                <div className="flex flex-col gap-0.5">
                  <span className="font-mono text-mono-sm">{row.ip}</span>
                  <span className="font-label text-label-xs text-light-outline dark:text-dark-outline">{row.ip_location}</span>
                </div>
              ) : (
                "—"
              )}
            </Td>
          </tr>
        ))}
      </tbody>
      {rows.length === 0 && (
        <tbody>
          <tr>
            <Td colSpan={6}>
              <EmptyText className="py-gutter-md">暂无审计记录。</EmptyText>
            </Td>
          </tr>
        </tbody>
      )}
    </TableShell>
  );
}
