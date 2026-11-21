import type { ChannelStatus, Env } from "../types";

export interface RetryPolicy {
  maxAttempts: number;
  baseMs: number;
  maxDelayMs: number;
}

export interface RetryOptions<T> {
  policy?: Partial<RetryPolicy>;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
  shouldRetry?: (error: unknown) => boolean;
  onFailure?: (error: unknown, attempt: number, nextDelayMs: number | null) => Promise<T | void> | T | void;
}

export interface RetryOutcome<T> {
  result?: T;
  error?: unknown;
  attempts: number;
}

export interface DeadLetterInput {
  taskId: number | null;
  projectId: string;
  channel: string;
  payload: unknown;
  attempt: number;
  reason: string;
}

export interface DeadLetterRecord extends DeadLetterInput {
  id: number;
  createdAt: string;
  retriedAt: string | null;
}

export interface DeliveryAttemptRecord {
  id: number;
  taskId: number;
  channel: string;
  attempt: number;
  status: ChannelStatus;
  error: string | null;
  latencyMs: number;
  nextRunAt: string | null;
  createdAt: string;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = { maxAttempts: 3, baseMs: 200, maxDelayMs: 60_000 };

export function backoffDelayMs(
  attempt: number,
  policy: Partial<RetryPolicy> = {},
  random: () => number = Math.random,
): number {
  const baseMs = clamp(policy.baseMs, DEFAULT_RETRY_POLICY.baseMs, 1, 60_000);
  const maxDelayMs = clamp(policy.maxDelayMs, DEFAULT_RETRY_POLICY.maxDelayMs, baseMs, 3_600_000);
  const safeAttempt = Math.max(0, Math.floor(attempt));
  return Math.min(maxDelayMs, baseMs * 2 ** safeAttempt + Math.floor(random() * baseMs));
}

export async function executeWithRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions<T> = {},
): Promise<RetryOutcome<T>> {
  const maxAttempts = clamp(options.policy?.maxAttempts, DEFAULT_RETRY_POLICY.maxAttempts, 1, 20);
  const random = options.random || Math.random;
  const pause = options.sleep || defaultSleep;
  const shouldRetry = options.shouldRetry || (() => true);
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return { result: await operation(attempt), attempts: attempt + 1 };
    } catch (error) {
      lastError = error;
      const final = attempt === maxAttempts - 1 || !shouldRetry(error);
      const delay = final ? null : backoffDelayMs(attempt, { ...options.policy, maxAttempts }, random);
      await options.onFailure?.(error, attempt + 1, delay);
      if (final) return { error, attempts: attempt + 1 };
      if (delay !== null) await pause(delay);
    }
  }
  return { error: lastError, attempts: maxAttempts };
}

export async function recordDeliveryAttempt(
  env: Env,
  input: {
    taskId: number;
    channel: string;
    attempt: number;
    status: ChannelStatus;
    error?: string;
    latencyMs?: number;
    nextRunAt?: string;
  },
): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO delivery_attempts (task_id, channel, attempt, status, error, latency_ms, next_run_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      input.taskId,
      input.channel,
      Math.max(1, Math.floor(input.attempt)),
      input.status,
      input.error || null,
      Math.max(0, Math.floor(input.latencyMs || 0)),
      input.nextRunAt || null,
    )
    .run();
}

export async function writeDeadLetter(env: Env, input: DeadLetterInput): Promise<number> {
  const result = await env.DB.prepare(
    `INSERT INTO dead_letters (task_id, project_id, channel, payload, attempt, reason)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      input.taskId,
      input.projectId,
      input.channel,
      JSON.stringify(input.payload),
      Math.max(1, Math.floor(input.attempt)),
      input.reason.slice(0, 2000),
    )
    .run();
  return Number(result.meta.last_row_id);
}

export async function deadLettersForTask(env: Env, taskId: number): Promise<DeadLetterRecord[]> {
  const rows = await env.DB.prepare("SELECT * FROM dead_letters WHERE task_id = ? ORDER BY created_at DESC, id DESC")
    .bind(taskId)
    .all();
  return (rows.results || []).map(rowToDeadLetter);
}

export async function deliveryAttemptsForTask(env: Env, taskId: number): Promise<DeliveryAttemptRecord[]> {
  const rows = await env.DB.prepare("SELECT * FROM delivery_attempts WHERE task_id = ? ORDER BY created_at ASC, id ASC")
    .bind(taskId)
    .all();
  return (rows.results || []).map((row) => ({
    id: Number(row.id),
    taskId: Number(row.task_id),
    channel: String(row.channel),
    attempt: Number(row.attempt),
    status: String(row.status) as ChannelStatus,
    error: row.error ? String(row.error) : null,
    latencyMs: Number(row.latency_ms || 0),
    nextRunAt: row.next_run_at ? String(row.next_run_at) : null,
    createdAt: String(row.created_at),
  }));
}

function rowToDeadLetter(row: Record<string, unknown>): DeadLetterRecord {
  return {
    id: Number(row.id),
    taskId: row.task_id === null || row.task_id === undefined ? null : Number(row.task_id),
    projectId: String(row.project_id),
    channel: String(row.channel),
    payload: parseJson(row.payload),
    attempt: Number(row.attempt),
    reason: String(row.reason),
    createdAt: String(row.created_at),
    retriedAt: row.retried_at ? String(row.retried_at) : null,
  };
}

function parseJson(value: unknown): unknown {
  try {
    return JSON.parse(String(value || "null")) as unknown;
  } catch {
    return null;
  }
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
