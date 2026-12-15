import { generateApiKey, newId } from "../crypto";
import type { ApiScope, Env, Project } from "../types";

export type { ApiScope };

export const DEFAULT_TEAM_ID = "team_default";
export const TEAM_ROLES = ["owner", "admin", "member", "viewer"] as const;
export const API_SCOPES = ["team:read", "project:write", "notify:send", "settings:manage"] as const;

export type TeamRole = (typeof TEAM_ROLES)[number];

export interface Team {
  id: string;
  name: string;
  slug: string;
  ownerEmail: string;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMember {
  id: string;
  teamId: string;
  email: string;
  role: TeamRole;
  createdAt: string;
}

export interface TeamInvite {
  id: string;
  teamId: string;
  code: string;
  role: TeamRole;
  createdBy: string;
  expiresAt: string;
  revokedAt: string | null;
  usedAt: string | null;
  usedBy: string | null;
  createdAt: string;
}

export interface TeamContext {
  team: Team;
  member: TeamMember;
}

export interface AuditLog {
  id: number;
  teamId: string;
  actor: string;
  action: string;
  targetType: string;
  targetId: string | null;
  detail: string | null;
  createdAt: string;
}

export function isTeamRole(value: unknown): value is TeamRole {
  return typeof value === "string" && (TEAM_ROLES as readonly string[]).includes(value);
}

export function isApiScope(value: unknown): value is ApiScope {
  return typeof value === "string" && (API_SCOPES as readonly string[]).includes(value);
}

export function hasPermission(role: TeamRole, scope: ApiScope): boolean {
  if (role === "owner" || role === "admin") return true;
  if (role === "member") return scope !== "settings:manage";
  return scope === "team:read";
}

export async function ensureTeamContext(env: Env, email: string, requestedTeamId?: string): Promise<TeamContext> {
  if (requestedTeamId) {
    const requested = await getTeamMembership(env, requestedTeamId, email);
    if (requested) return requested;
  }
  const existing = await env.DB.prepare(
    `SELECT t.*, m.id AS member_id, m.email AS member_email, m.role, m.created_at AS member_created_at
     FROM team_members m JOIN teams t ON t.id = m.team_id
     WHERE m.email = ? AND t.deleted = 0 ORDER BY m.created_at ASC LIMIT 1`,
  )
    .bind(email)
    .first();
  if (existing) return contextFromJoinedRow(existing);
  await env.DB.prepare("INSERT OR IGNORE INTO teams (id, name, slug, owner_email) VALUES (?, ?, ?, ?)")
    .bind(DEFAULT_TEAM_ID, "默认团队", "default", email)
    .run();
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?")
    .bind(DEFAULT_TEAM_ID)
    .first<{ n: number }>();
  const role: TeamRole = Number(count?.n || 0) === 0 ? "owner" : "member";
  const memberId = newId("mem");
  await env.DB.prepare("INSERT OR IGNORE INTO team_members (id, team_id, email, role) VALUES (?, ?, ?, ?)")
    .bind(memberId, DEFAULT_TEAM_ID, email, role)
    .run();
  const created = await getTeamMembership(env, DEFAULT_TEAM_ID, email);
  if (!created) throw new Error("无法初始化默认团队");
  return created;
}

export async function getTeamMembership(env: Env, teamId: string, email: string): Promise<TeamContext | null> {
  const row = await env.DB.prepare(
    `SELECT t.*, m.id AS member_id, m.email AS member_email, m.role, m.created_at AS member_created_at
     FROM team_members m JOIN teams t ON t.id = m.team_id
     WHERE m.team_id = ? AND m.email = ? AND t.deleted = 0`,
  )
    .bind(teamId, email)
    .first();
  return row ? contextFromJoinedRow(row) : null;
}

export async function listTeamsForUser(env: Env, email: string): Promise<TeamContext[]> {
  const rows = await env.DB.prepare(
    `SELECT t.*, m.id AS member_id, m.email AS member_email, m.role, m.created_at AS member_created_at
     FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.email = ? AND t.deleted = 0
     ORDER BY t.created_at ASC`,
  )
    .bind(email)
    .all();
  return (rows.results || []).map(contextFromJoinedRow);
}

export async function createTeam(env: Env, name: string, ownerEmail: string): Promise<TeamContext> {
  const id = newId("team");
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO teams (id, name, slug, owner_email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, name.trim(), id, ownerEmail, now, now)
    .run();
  await env.DB.prepare("INSERT INTO team_members (id, team_id, email, role) VALUES (?, ?, ?, 'owner')")
    .bind(newId("mem"), id, ownerEmail)
    .run();
  await recordAudit(env, id, ownerEmail, "team.create", "team", id, name);
  const context = await getTeamMembership(env, id, ownerEmail);
  if (!context) throw new Error("团队创建后读取失败");
  return context;
}

export async function listTeamMembers(env: Env, teamId: string): Promise<TeamMember[]> {
  const rows = await env.DB.prepare("SELECT * FROM team_members WHERE team_id = ? ORDER BY created_at ASC")
    .bind(teamId)
    .all();
  return (rows.results || []).map(rowToMember);
}

export async function listTeamInvites(env: Env, teamId: string): Promise<TeamInvite[]> {
  const rows = await env.DB.prepare("SELECT * FROM team_invite WHERE team_id = ? ORDER BY created_at DESC LIMIT 100")
    .bind(teamId)
    .all();
  return (rows.results || []).map((row) => ({
    id: String(row.id),
    teamId: String(row.team_id),
    code: String(row.code),
    role: String(row.role) as TeamRole,
    createdBy: String(row.created_by),
    expiresAt: String(row.expires_at),
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    usedAt: row.used_at ? String(row.used_at) : null,
    usedBy: row.used_by ? String(row.used_by) : null,
    createdAt: String(row.created_at),
  }));
}

export async function createTeamInvite(
  env: Env,
  teamId: string,
  role: Exclude<TeamRole, "owner">,
  createdBy: string,
): Promise<TeamInvite> {
  const id = newId("inv");
  const code = generateApiKey();
  const now = new Date().toISOString();
  const invite: TeamInvite = {
    id,
    teamId,
    code,
    role,
    createdBy,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    revokedAt: null,
    usedAt: null,
    usedBy: null,
    createdAt: now,
  };
  await env.DB.prepare(
    `INSERT INTO team_invite (id, team_id, code, role, created_by, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, teamId, code, role, createdBy, invite.expiresAt, now)
    .run();
  await recordAudit(env, teamId, createdBy, "invite.create", "invite", id, role);
  return invite;
}

export async function acceptTeamInvite(env: Env, code: string, email: string): Promise<TeamContext | null> {
  const row = await env.DB.prepare(
    `SELECT * FROM team_invite WHERE code = ? AND revoked_at IS NULL AND used_at IS NULL AND expires_at > ?`,
  )
    .bind(code, new Date().toISOString())
    .first();
  if (!row) return null;
  const teamId = String(row.team_id);
  const role = String(row.role) as TeamRole;
  await env.DB.prepare(
    `INSERT INTO team_members (id, team_id, email, role) VALUES (?, ?, ?, ?)
     ON CONFLICT(team_id, email) DO UPDATE SET role = excluded.role`,
  )
    .bind(newId("mem"), teamId, email, role)
    .run();
  await env.DB.prepare("UPDATE team_invite SET used_at = ?, used_by = ? WHERE id = ?")
    .bind(new Date().toISOString(), email, String(row.id))
    .run();
  await recordAudit(env, teamId, email, "invite.accept", "invite", String(row.id), role);
  return getTeamMembership(env, teamId, email);
}

export async function revokeTeamInvite(env: Env, teamId: string, inviteId: string, actor: string): Promise<boolean> {
  const result = await env.DB.prepare(
    "UPDATE team_invite SET revoked_at = ? WHERE id = ? AND team_id = ? AND revoked_at IS NULL AND used_at IS NULL",
  )
    .bind(new Date().toISOString(), inviteId, teamId)
    .run();
  if (Number(result.meta.changes)) await recordAudit(env, teamId, actor, "invite.revoke", "invite", inviteId);
  return Number(result.meta.changes) > 0;
}

export async function updateTeamMemberRole(
  env: Env,
  teamId: string,
  memberId: string,
  role: TeamRole,
  actor: string,
): Promise<boolean> {
  const member = await env.DB.prepare("SELECT * FROM team_members WHERE id = ? AND team_id = ?")
    .bind(memberId, teamId)
    .first();
  if (!member || !(await ownerCanChange(env, teamId, String(member.email), role))) return false;
  const result = await env.DB.prepare("UPDATE team_members SET role = ? WHERE id = ? AND team_id = ?")
    .bind(role, memberId, teamId)
    .run();
  if (Number(result.meta.changes)) await recordAudit(env, teamId, actor, "member.role", "member", memberId, role);
  return Number(result.meta.changes) > 0;
}

export async function removeTeamMember(env: Env, teamId: string, memberId: string, actor: string): Promise<boolean> {
  const member = await env.DB.prepare("SELECT * FROM team_members WHERE id = ? AND team_id = ?")
    .bind(memberId, teamId)
    .first();
  if (!member || !(await ownerCanChange(env, teamId, String(member.email), "viewer"))) return false;
  const result = await env.DB.prepare("DELETE FROM team_members WHERE id = ? AND team_id = ?")
    .bind(memberId, teamId)
    .run();
  if (Number(result.meta.changes)) await recordAudit(env, teamId, actor, "member.remove", "member", memberId);
  return Number(result.meta.changes) > 0;
}

export async function softDeleteTeam(env: Env, teamId: string, actor: string): Promise<boolean> {
  if (teamId === DEFAULT_TEAM_ID) return false;
  const now = new Date().toISOString();
  const result = await env.DB.prepare("UPDATE teams SET deleted = 1, updated_at = ? WHERE id = ? AND deleted = 0")
    .bind(now, teamId)
    .run();
  if (Number(result.meta.changes)) {
    await invalidateTeamProjects(env, teamId, now);
    await env.DB.prepare(
      "UPDATE projects SET deleted = 1, enabled = 0, deleted_at = ?, updated_at = ? WHERE team_id = ?",
    )
      .bind(now, now, teamId)
      .run();
    await recordAudit(env, teamId, actor, "team.delete", "team", teamId);
  }
  return Number(result.meta.changes) > 0;
}

export async function recordAudit(
  env: Env,
  teamId: string,
  actor: string,
  action: string,
  targetType: string,
  targetId?: string,
  detail?: string,
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO audit_logs (team_id, actor, action, target_type, target_id, detail) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(teamId, actor, action, targetType, targetId || null, detail || null)
    .run();
}

export async function listAuditLogs(env: Env, teamId: string, limit = 100): Promise<AuditLog[]> {
  const rows = await env.DB.prepare(
    "SELECT * FROM audit_logs WHERE team_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
  )
    .bind(teamId, Math.min(500, Math.max(1, limit)))
    .all();
  return (rows.results || []).map((row) => ({
    id: Number(row.id),
    teamId: String(row.team_id),
    actor: String(row.actor),
    action: String(row.action),
    targetType: String(row.target_type),
    targetId: row.target_id ? String(row.target_id) : null,
    detail: row.detail ? String(row.detail) : null,
    createdAt: String(row.created_at),
  }));
}

async function invalidateTeamProjects(env: Env, teamId: string, now: string): Promise<void> {
  const rows = await env.DB.prepare("SELECT id, api_key_hash FROM projects WHERE team_id = ?")
    .bind(teamId)
    .all<{ id: string; api_key_hash: string }>();
  for (const row of rows.results || []) {
    const cached = (await env.NOTIFY_KV.get(`project:${row.id}`, "json")) as Project | null;
    if (cached) {
      cached.deleted = true;
      cached.enabled = false;
      cached.updatedAt = now;
      await env.NOTIFY_KV.put(`project:${row.id}`, JSON.stringify(cached));
    }
    await env.NOTIFY_KV.delete(`project_key:${row.api_key_hash}`);
  }
}

async function ownerCanChange(env: Env, teamId: string, email: string, nextRole: TeamRole): Promise<boolean> {
  const current = await env.DB.prepare("SELECT role FROM team_members WHERE team_id = ? AND email = ?")
    .bind(teamId, email)
    .first<{ role: string }>();
  if (current?.role !== "owner" || nextRole === "owner") return true;
  const owners = await env.DB.prepare("SELECT COUNT(*) AS n FROM team_members WHERE team_id = ? AND role = 'owner'")
    .bind(teamId)
    .first<{ n: number }>();
  return Number(owners?.n || 0) > 1;
}

function contextFromJoinedRow(row: Record<string, unknown>): TeamContext {
  return {
    team: {
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      ownerEmail: String(row.owner_email || ""),
      deleted: Number(row.deleted) === 1,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    },
    member: {
      id: String(row.member_id),
      teamId: String(row.id),
      email: String(row.member_email || ""),
      role: String(row.role) as TeamRole,
      createdAt: String(row.member_created_at),
    },
  };
}

function rowToMember(row: Record<string, unknown>): TeamMember {
  return {
    id: String(row.id),
    teamId: String(row.team_id),
    email: String(row.email),
    role: String(row.role) as TeamRole,
    createdAt: String(row.created_at),
  };
}
