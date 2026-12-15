import { dispatchPayload } from "../notify";
import { getProject } from "../projects";
import { insertTask } from "../tasks";
import type { Env, NotifyPayload, Project } from "../types";
import { uniqueChannels, validateNotifyPayload } from "../validate";
import { writeDeadLetter } from "./retry";

export function minuteBucket(date = new Date()): string {
  const value = new Date(date);
  value.setUTCSeconds(0, 0);
  return value.toISOString();
}

export function batchKey(projectId: string, date = new Date()): string {
  return `batch_${projectId}_${Math.floor(new Date(minuteBucket(date)).getTime() / 60_000)}`;
}

export function mergeBatchPayload(existing: NotifyPayload | null, incoming: NotifyPayload): NotifyPayload {
  if (!existing) return { ...incoming, level: "summary" };
  const details = [...existing.data.details, ...incoming.data.details].slice(0, 1000);
  const content = [existing.content, incoming.content]
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join("\n\n---\n\n")
    .slice(0, 5000);
  return {
    source: existing.source || incoming.source,
    title: `${incoming.source} 同分钟汇总`,
    content,
    level: "summary",
    channel: uniqueChannels([...existing.channel, ...incoming.channel]),
    data: {
      total: existing.data.total + incoming.data.total,
      success: existing.data.success + incoming.data.success,
      failed: existing.data.failed + incoming.data.failed,
      details,
    },
  };
}

export async function scheduleBatch(env: Env, project: Project, payload: NotifyPayload): Promise<string> {
  env.TEAM_ID = project.teamId;
  const key = batchKey(project.id);
  const lockKey = `batchlock:${key}`;
  const runAt = new Date(new Date(minuteBucket()).getTime() + 60_000).toISOString();
  await env.NOTIFY_KV.put(lockKey, "1", { expirationTtl: 10 });
  try {
    const row = await env.DB.prepare("SELECT payload FROM notification_batches WHERE id = ? AND status = 'scheduled'")
      .bind(key)
      .first<{ payload: string }>();
    const existing = row ? payloadFromJson(row.payload) : null;
    const merged = mergeBatchPayload(existing, payload);
    await env.DB.prepare(
      `INSERT INTO notification_batches (id, project_id, minute, payload, run_at, status)
       VALUES (?, ?, ?, ?, ?, 'scheduled')
       ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, run_at = excluded.run_at, updated_at = CURRENT_TIMESTAMP`,
    )
      .bind(key, project.id, minuteBucket(), JSON.stringify(merged), runAt)
      .run();
  } finally {
    await env.NOTIFY_KV.delete(lockKey).catch(() => undefined);
  }
  const delayMs = Math.max(0, Date.parse(runAt) - Date.now());
  if (delayMs <= 60_000) {
    setTimeout(() => {
      void flushBatch(env, key).catch(() => undefined);
    }, delayMs);
  }
  return key;
}

export async function flushBatch(env: Env, key: string): Promise<boolean> {
  const claimed = await env.DB.prepare(
    "UPDATE notification_batches SET status = 'running', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'scheduled'",
  )
    .bind(key)
    .run();
  if (!Number(claimed.meta.changes)) return false;
  const row = await env.DB.prepare("SELECT * FROM notification_batches WHERE id = ?").bind(key).first();
  if (!row) return false;
  try {
    const payload = payloadFromJson(String(row.payload));
    const project = await getProject(env, String(row.project_id));
    if (!project) throw new Error("批量发送项目不存在");
    env.TEAM_ID = project.teamId;
    const taskId = await insertTask(env, project.id, payload, { sendStatus: "pending" });
    const outcome = await dispatchPayload(env, project, payload, taskId);
    if (outcome.sendStatus === "failed") {
      const reason = outcome.errors.join("; ") || "批量发送全部失败";
      await writeDeadLetter(env, {
        taskId,
        projectId: project.id,
        channel: "batch",
        payload,
        attempt: 1,
        reason,
      });
      await env.DB.prepare(
        "UPDATE notification_batches SET status = 'dead', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      )
        .bind(key)
        .run();
    } else {
      await env.DB.prepare(
        "UPDATE notification_batches SET status = 'completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      )
        .bind(key)
        .run();
    }
    return true;
  } catch (error) {
    await writeDeadLetter(env, {
      taskId: null,
      projectId: String(row.project_id),
      channel: "batch",
      payload: parseUnknownJson(row.payload),
      attempt: 1,
      reason: error instanceof Error ? error.message : String(error),
    });
    await env.DB.prepare("UPDATE notification_batches SET status = 'dead', updated_at = CURRENT_TIMESTAMP WHERE id = ?")
      .bind(key)
      .run();
    return true;
  }
}

export async function processDueBatches(env: Env, limit = 10): Promise<number> {
  const rows = await env.DB.prepare(
    "SELECT id FROM notification_batches WHERE status = 'scheduled' AND run_at <= ? ORDER BY run_at ASC LIMIT ?",
  )
    .bind(new Date().toISOString(), Math.min(100, Math.max(1, limit)))
    .all<{ id: string }>();
  let processed = 0;
  for (const row of rows.results || []) {
    if (await flushBatch(env, row.id)) processed += 1;
  }
  return processed;
}

function payloadFromJson(value: string): NotifyPayload {
  const parsed = validateNotifyPayload({ ...recordFromJson(value), level: "summary" });
  if (!parsed.ok) throw new Error(`批量载荷无效: ${parsed.errors.map((error) => error.message).join("; ")}`);
  return parsed.value;
}

function recordFromJson(value: string): Record<string, unknown> {
  const parsed = parseUnknownJson(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("批量载荷不是 JSON 对象");
  return parsed as Record<string, unknown>;
}

function parseUnknownJson(value: unknown): unknown {
  try {
    return JSON.parse(String(value || "null")) as unknown;
  } catch {
    return null;
  }
}
