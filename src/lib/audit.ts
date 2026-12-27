import type { Db } from "./db";
import type { User } from "./auth";

/** The activity log: what changed about the workspace, and who did it. */
export const AUDIT_DAYS = 365;

export const ACTIONS = {
  "member.role": "Changed a role", "member.groups": "Changed someone's groups", "member.deactivated": "Deactivated someone", "member.reactivated": "Reactivated someone",
  "member.deleted": "Deleted an account", "member.left": "Deleted their own account", "member.joined": "Joined",
  "invite.sent": "Invited someone", "invite.revoked": "Revoked an invite",
  "group.created": "Created a group", "group.renamed": "Renamed a group", "group.deleted": "Deleted a group",
  "document.deleted": "Deleted someone else's document", "workspace.renamed": "Renamed the workspace", "settings.changed": "Changed a setting",
  "key.created": "Created an API key", "key.revoked": "Revoked an API key",
  "connection.added": "Connected an app", "connection.removed": "Disconnected an app", "billing.changed": "Changed the plan",
} as const;
export type Action = keyof typeof ACTIONS;

/** Call inside the change's own transaction where there is one, so neither happens without the other. */
export async function audit(db: Db, actor: Pick<User, "orgId" | "name">, action: Action, detail = ""): Promise<void> {
  await db.query("INSERT INTO audit_log (org_id, actor_name, action, detail) VALUES ($1,$2,$3,$4)", [actor.orgId, actor.name, action, detail.slice(0, 500)]);
}

export interface AuditEntry { id: string; who: string; what: string; detail: string; at: string }
export const AUDIT_PAGE = 100;
export async function auditLog(db: Db, admin: User, page = 0): Promise<{ entries: AuditEntry[]; more: boolean }> {
  const rows = (await db.query(
    "SELECT id, actor_name, action, detail, created_at FROM audit_log WHERE org_id=$1 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3", [admin.orgId, AUDIT_PAGE + 1, page * AUDIT_PAGE])).rows;
  return {
    more: rows.length > AUDIT_PAGE,
    entries: rows.slice(0, AUDIT_PAGE).map((r: any) => ({ id: r.id, who: r.actor_name, what: ACTIONS[r.action as Action] ?? r.action, detail: r.detail, at: new Date(r.created_at).toISOString() })),
  };
}
