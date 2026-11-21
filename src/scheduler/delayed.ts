import { recordQueueDepth } from "../metrics/collector";
import { dispatchPayload } from "../notify";
import { getProject } from "../projects";
import { getTask } from "../tasks";
import type { Env, NotifyPayload, ScheduledQueueMessage, TaskRecord } from "../types";
import { executeWithRetry, writeDeadLetter } from "./retry";

const LOCK_TTL_SEC = 120;
const MAX_TIMER_MS = 60_000;

export async function scheduleNotify(env: Env, taskId: number, runAt: Date | string | number): Promise<string> {
  if (!Number.isInteger(taskId) || taskId <= 0) throw new Error("taskId 必须是正整数");
  const runAtMs = new Date(runAt).getTime();
  if (!Number.isFinite(runAtMs)) throw new Error("runAt 必须是有效时间");
  const task = await getTask(env, taskId);
  if (!task) throw new Error("任务不存在");
  const scheduleId = `sch_${taskId}_${Math.floor(runAtMs / 1000)}`;
  const runAtIso = new Date(runAtMs).toISOString();
  await env.DB.prepare(
    `INSERT OR IGNORE INTO scheduled_tasks (id, task_id, project_id, run_at, status)
     VALUES (?, ?, ?, ?, 'scheduled')`,
  )
    .bind(scheduleId, taskId, task.projectId, runAtIso)
    .run();

  const delayMs = Math.max(0, runAtMs - Date.now());
  if (env.NOTIFY_QUEUE) {
    await env.NOTIFY_QUEUE.send({ scheduleId, taskId }, { delaySeconds: Math.min(43_200, Math.floor(delayMs / 1000)) });
  } else if (delayMs <= MAX_TIMER_MS) {
    setTimeout(() => {
      void runScheduledNotify(env, scheduleId).catch(() => undefined);
    }, delayMs);
  }
  return scheduleId;
}

export async function runScheduledNotify(env: Env, scheduleId: string): Promise<boolean> {
  if (!(await acquireSchedule(env, scheduleId))) return false;
  const lockKey = `schedlock:${scheduleId}`;
  try {
    const row = await env.DB.prepare("SELECT * FROM scheduled_tasks WHERE id = ?").bind(scheduleId).first();
    if (!row) return false;
    const taskId = Number(row.task_id);
    const [task, project] = await Promise.all([getTask(env, taskId), getProject(env, String(row.project_id))]);
    if (!task || !project) {
      const reason = "任务或项目已删除，无法执行延迟发送";
      await writeDeadLetter(env, {
        taskId,
        projectId: String(row.project_id),
        channel: "scheduler",
        payload: row,
        attempt: Number(row.attempts || 0) + 1,
        reason,
      });
      await finishSchedule(env, scheduleId, "dead", reason);
      return true;
    }
    env.TEAM_ID = project.teamId;
    const payload = payloadFromTask(task, project.channels);
    const outcome = await executeWithRetry(
      async (attempt) => {
        const result = await dispatchPayload(env, project, payload, taskId, attempt + 1);
        if (result.sendStatus === "failed") throw new Error(result.errors.join("; ") || "所有通道发送失败");
        return result;
      },
      {
        policy: { maxAttempts: 3, baseMs: 1000, maxDelayMs: 10_000 },
        onFailure: async (error, attempt, nextDelayMs) => {
          const reason = error instanceof Error ? error.message : String(error);
          if (nextDelayMs === null) {
            await writeDeadLetter(env, {
              taskId,
              projectId: project.id,
              channel: "scheduler",
              payload,
              attempt,
              reason,
            });
            await finishSchedule(env, scheduleId, "dead", reason, attempt);
          } else {
            const nextRunAt = new Date(Date.now() + nextDelayMs).toISOString();
            await env.DB.prepare(
              "UPDATE scheduled_tasks SET status = 'retry', run_at = ?, attempts = ?, last_error = ? WHERE id = ?",
            )
              .bind(nextRunAt, attempt, reason, scheduleId)
              .run();
          }
        },
      },
    );
    if (outcome.result) await finishSchedule(env, scheduleId, "completed", null, outcome.attempts);
    return true;
  } finally {
    await env.NOTIFY_KV.delete(lockKey).catch(() => undefined);
  }
}

export async function processDueSchedules(env: Env, limit = 10): Promise<number> {
  const depth = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM scheduled_tasks WHERE status IN ('scheduled', 'retry')",
  )
    .bind()
    .first<{ n: number }>();
  await recordQueueDepth(env, Number(depth?.n || 0)).catch(() => undefined);
  const now = new Date().toISOString();
  const stale = new Date(Date.now() - 5 * 60_000).toISOString();
  const rows = await env.DB.prepare(
    `SELECT id FROM scheduled_tasks
     WHERE run_at <= ? AND (status IN ('scheduled', 'retry') OR (status = 'running' AND locked_at < ?))
     ORDER BY run_at ASC LIMIT ?`,
  )
    .bind(now, stale, Math.min(100, Math.max(1, limit)))
    .all<{ id: string }>();
  let processed = 0;
  for (const row of rows.results || []) {
    if (await runScheduledNotify(env, row.id)) processed += 1;
  }
  return processed;
}

export async function handleScheduledQueue(batch: MessageBatch<ScheduledQueueMessage>, env: Env): Promise<void> {
  for (const message of batch.messages) {
    try {
      await runScheduledNotify(env, message.body.scheduleId);
      message.ack();
    } catch {
      message.retry();
    }
  }
}

export async function resendTask(env: Env, taskId: number): Promise<string> {
  return scheduleNotify(env, taskId, new Date());
}

export function payloadFromTask(task: TaskRecord, channels: NotifyPayload["channel"]): NotifyPayload {
  return {
    source: task.source,
    title: task.title,
    content: task.content,
    level: task.level,
    channel: channels,
    data: task.data || { total: 0, success: 0, failed: 0, details: [] },
  };
}

async function acquireSchedule(env: Env, scheduleId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const stale = new Date(Date.now() - 5 * 60_000).toISOString();
  const result = await env.DB.prepare(
    `UPDATE scheduled_tasks SET status = 'running', locked_at = ?, attempts = attempts + 1
     WHERE id = ? AND run_at <= ? AND (status IN ('scheduled', 'retry') OR (status = 'running' AND locked_at < ?))`,
  )
    .bind(now, scheduleId, now, stale)
    .run();
  if (!Number(result.meta.changes)) return false;
  const lockKey = `schedlock:${scheduleId}`;
  const existing = await env.NOTIFY_KV.get(lockKey);
  if (existing) return false;
  await env.NOTIFY_KV.put(lockKey, now, { expirationTtl: LOCK_TTL_SEC });
  return true;
}

async function finishSchedule(
  env: Env,
  scheduleId: string,
  status: "completed" | "dead",
  error: string | null,
  attempts?: number,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE scheduled_tasks SET status = ?, completed_at = CURRENT_TIMESTAMP, last_error = ?,
       attempts = COALESCE(?, attempts) WHERE id = ?`,
  )
    .bind(status, error, attempts ?? null, scheduleId)
    .run();
}
