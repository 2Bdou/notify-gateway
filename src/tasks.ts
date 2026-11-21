import { DEFAULT_TEAM_ID } from "./auth/team";
import type { Env, NotifyData, NotifyPayload, SendStatus, TaskRecord } from "./types";
import { deriveSendStatus, escapeCsv } from "./validate";

export async function insertTask(
  env: Env,
  projectId: string,
  payload: NotifyPayload,
  extra: Partial<TaskRecord>,
): Promise<number> {
  const sendStatus = extra.sendStatus || "pending";
  const result = await env.DB.prepare(
    `INSERT INTO tasks (
      project_id, team_id, source, title, content, level, data,
      email_status, telegram_status, email_message_id, telegram_message_id,
      send_status, error
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      projectId,
      env.TEAM_ID || DEFAULT_TEAM_ID,
      payload.source,
      payload.title,
      payload.content,
      payload.level,
      JSON.stringify(payload.data),
      extra.emailStatus ?? null,
      extra.telegramStatus ?? null,
      extra.emailMessageId ?? null,
      extra.telegramMessageId ?? null,
      sendStatus,
      extra.error ?? null,
    )
    .run();
  return Number(result.meta.last_row_id);
}

export async function updateTaskOutcome(env: Env, id: number, extra: Partial<TaskRecord>): Promise<void> {
  const sendStatus = extra.sendStatus || deriveSendStatus({ email: extra.emailStatus, telegram: extra.telegramStatus });
  await env.DB.prepare(
    `UPDATE tasks SET
      email_status = ?, telegram_status = ?, email_message_id = ?, telegram_message_id = ?,
      send_status = ?, error = ?
     WHERE id = ? AND team_id = ?`,
  )
    .bind(
      extra.emailStatus ?? null,
      extra.telegramStatus ?? null,
      extra.emailMessageId ?? null,
      extra.telegramMessageId ?? null,
      sendStatus,
      extra.error ?? null,
      id,
      env.TEAM_ID || DEFAULT_TEAM_ID,
    )
    .run();
}

export const TASK_PAGE_SIZE = 50;
export const TASK_LIST_MAX = 200;
export const TASK_EXPORT_MAX = 2000;
export const TASK_DELETE_MAX = 200;

export interface TaskFilter {
  projectId?: string;
  status?: SendStatus;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  maxLimit?: number;
}

export function taskWhere(
  filter: Pick<TaskFilter, "projectId" | "status" | "from" | "to">,
  teamId?: string,
): {
  clause: string;
  binds: unknown[];
} {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (teamId) {
    where.push("team_id = ?");
    binds.push(teamId);
  }
  if (filter.projectId) {
    where.push("project_id = ?");
    binds.push(filter.projectId);
  }
  if (filter.status) {
    where.push("send_status = ?");
    binds.push(filter.status);
  }
  if (filter.from) {
    where.push("created_at >= ?");
    binds.push(filter.from);
  }
  if (filter.to) {
    where.push("created_at <= ?");
    binds.push(filter.to);
  }
  return { clause: where.length ? `WHERE ${where.join(" AND ")}` : "", binds };
}

export function parseTaskIds(raw: unknown): number[] {
  const ids: number[] = [];
  const seen = new Set<number>();
  const push = (value: unknown) => {
    if (value === undefined || value === null || value === "") return;
    if (Array.isArray(value)) {
      for (const item of value) push(item);
      return;
    }
    if (typeof value === "string" && value.includes(",")) {
      for (const part of value.split(",")) push(part.trim());
      return;
    }
    const text = String(value).trim();
    if (!/^\d{1,12}$/.test(text)) return;
    const id = Number(text);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };
  push(raw);
  return ids;
}

export async function listTasks(env: Env, filter: TaskFilter): Promise<{ items: TaskRecord[]; total: number }> {
  const { clause, binds } = taskWhere(filter, env.TEAM_ID);
  const totalRow = await env.DB.prepare(`SELECT COUNT(*) as n FROM tasks ${clause}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rawLimit = filter.limit ?? TASK_PAGE_SIZE;
  const cap =
    filter.maxLimit && Number.isFinite(filter.maxLimit)
      ? Math.min(Math.max(Math.floor(filter.maxLimit), 1), TASK_EXPORT_MAX)
      : TASK_LIST_MAX;
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), cap) : TASK_PAGE_SIZE;
  const offset = Number.isFinite(filter.offset) ? Math.max(Math.floor(filter.offset ?? 0), 0) : 0;
  const rows = await env.DB.prepare(`SELECT * FROM tasks ${clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .bind(...binds, limit, offset)
    .all();
  return {
    items: (rows.results || []).map(rowToTask),
    total: Number(totalRow?.n || 0),
  };
}

export async function deleteTasks(env: Env, ids: number[]): Promise<number> {
  const unique = parseTaskIds(ids);
  if (!unique.length) return 0;
  let deleted = 0;
  const chunkSize = 80;
  const teamCondition = env.TEAM_ID ? " AND team_id = ?" : "";
  for (let i = 0; i < unique.length; i += chunkSize) {
    const chunk = unique.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => "?").join(",");
    const result = await env.DB.prepare(`DELETE FROM tasks WHERE id IN (${placeholders})${teamCondition}`)
      .bind(...chunk, ...(env.TEAM_ID ? [env.TEAM_ID] : []))
      .run();
    deleted += Number(result.meta?.changes || 0);
  }
  return deleted;
}

export async function deleteTask(env: Env, id: number): Promise<boolean> {
  const deleted = await deleteTasks(env, [id]);
  return deleted > 0;
}

export async function deleteTasksMatching(
  env: Env,
  filter: Pick<TaskFilter, "projectId" | "status" | "from" | "to">,
): Promise<number> {
  const { clause, binds } = taskWhere(filter, env.TEAM_ID);
  const result = await env.DB.prepare(`DELETE FROM tasks ${clause}`)
    .bind(...binds)
    .run();
  return Number(result.meta?.changes || 0);
}

export async function getTask(env: Env, id: number): Promise<TaskRecord | null> {
  const teamCondition = env.TEAM_ID ? " AND team_id = ?" : "";
  const row = await env.DB.prepare(`SELECT * FROM tasks WHERE id = ?${teamCondition}`)
    .bind(...(env.TEAM_ID ? [id, env.TEAM_ID] : [id]))
    .first();
  return row ? rowToTask(row) : null;
}

export async function projectStats(env: Env, projectId: string) {
  const teamCondition = env.TEAM_ID ? " AND team_id = ?" : "";
  const row = await env.DB.prepare(
    `SELECT
      COUNT(*) as total,
      SUM(CASE WHEN send_status = 'sent' THEN 1 ELSE 0 END) as sent,
      SUM(CASE WHEN send_status = 'partial' THEN 1 ELSE 0 END) as partial,
      SUM(CASE WHEN send_status = 'failed' THEN 1 ELSE 0 END) as failed
     FROM tasks WHERE project_id = ?${teamCondition}`,
  )
    .bind(...(env.TEAM_ID ? [projectId, env.TEAM_ID] : [projectId]))
    .first<{ total: number; sent: number; partial: number; failed: number }>();
  return {
    total: Number(row?.total || 0),
    sent: Number(row?.sent || 0),
    partial: Number(row?.partial || 0),
    failed: Number(row?.failed || 0),
  };
}

export async function overviewStats(env: Env) {
  const taskWhere = env.TEAM_ID ? " WHERE team_id = ?" : "";
  const projectWhere = env.TEAM_ID ? " AND team_id = ?" : "";
  const binds = env.TEAM_ID ? [env.TEAM_ID] : [];
  const tasks = await env.DB.prepare(
    `SELECT
      COUNT(*) as total,
      SUM(CASE WHEN send_status = 'sent' THEN 1 ELSE 0 END) as sent,
      SUM(CASE WHEN send_status = 'partial' THEN 1 ELSE 0 END) as partial,
      SUM(CASE WHEN send_status = 'failed' THEN 1 ELSE 0 END) as failed
     FROM tasks${taskWhere}`,
  )
    .bind(...binds)
    .first<{ total: number; sent: number; partial: number; failed: number }>();
  const projects = await env.DB.prepare(`SELECT COUNT(*) as n FROM projects WHERE deleted = 0${projectWhere}`)
    .bind(...binds)
    .first<{ n: number }>();
  return {
    projects: Number(projects?.n || 0),
    total: Number(tasks?.total || 0),
    sent: Number(tasks?.sent || 0),
    partial: Number(tasks?.partial || 0),
    failed: Number(tasks?.failed || 0),
  };
}

export function tasksToCsv(items: TaskRecord[], names: Record<string, string>): string {
  const header = [
    "id",
    "created_at",
    "project_id",
    "project_name",
    "source",
    "title",
    "level",
    "send_status",
    "email_status",
    "telegram_status",
    "email_message_id",
    "telegram_message_id",
    "total",
    "success",
    "failed",
    "error",
  ];
  const lines = [header.join(",")];
  for (const t of items) {
    lines.push(
      [
        t.id,
        t.createdAt,
        t.projectId,
        names[t.projectId] || "",
        t.source,
        t.title,
        t.level,
        t.sendStatus,
        t.emailStatus || "",
        t.telegramStatus || "",
        t.emailMessageId || "",
        t.telegramMessageId || "",
        t.data?.total ?? "",
        t.data?.success ?? "",
        t.data?.failed ?? "",
        t.error || "",
      ]
        .map((v) => escapeCsv(String(v)))
        .join(","),
    );
  }
  return lines.join("\n");
}

function rowToTask(row: Record<string, unknown>): TaskRecord {
  let data: NotifyData | null = null;
  try {
    data = row.data ? (JSON.parse(String(row.data)) as NotifyData) : null;
  } catch {
    data = null;
  }
  return {
    id: Number(row.id),
    projectId: String(row.project_id),
    teamId: String(row.team_id || DEFAULT_TEAM_ID),
    source: String(row.source || ""),
    title: String(row.title || ""),
    content: String(row.content || ""),
    level: (row.level as TaskRecord["level"]) || "success",
    data,
    emailStatus: (row.email_status as TaskRecord["emailStatus"]) || null,
    telegramStatus: (row.telegram_status as TaskRecord["telegramStatus"]) || null,
    emailMessageId: row.email_message_id ? String(row.email_message_id) : null,
    telegramMessageId: row.telegram_message_id ? String(row.telegram_message_id) : null,
    sendStatus: (row.send_status as TaskRecord["sendStatus"]) || "pending",
    error: row.error ? String(row.error) : null,
    createdAt: String(row.created_at),
  };
}
