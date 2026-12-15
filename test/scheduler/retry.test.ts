import { describe, expect, it, vi } from "vitest";
import {
  backoffDelayMs,
  deadLettersForTask,
  deliveryAttemptsForTask,
  executeWithRetry,
  recordDeliveryAttempt,
  writeDeadLetter,
} from "../../src/scheduler/retry";
import type { Env } from "../../src/types";

describe("retry policy", () => {
  it("uses exponential backoff with jitter and a cap", () => {
    expect(backoffDelayMs(2, { baseMs: 100, maxDelayMs: 1000 }, () => 0.5)).toBe(450);
    expect(backoffDelayMs(10, { baseMs: 100, maxDelayMs: 500 }, () => 0.9)).toBe(500);
  });

  it("retries transient errors and reports each next delay", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const failures: Array<number | null> = [];
    let calls = 0;
    const outcome = await executeWithRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error("temporary");
        return "ok";
      },
      {
        policy: { maxAttempts: 3, baseMs: 100, maxDelayMs: 1000 },
        random: () => 0.5,
        sleep,
        onFailure: (_error, _attempt, delay) => {
          failures.push(delay);
        },
      },
    );
    expect(outcome).toEqual({ result: "ok", attempts: 3 });
    expect(failures).toEqual([150, 250]);
    expect(sleep).toHaveBeenNthCalledWith(1, 150);
    expect(sleep).toHaveBeenNthCalledWith(2, 250);
  });

  it("stops immediately on permanent errors", async () => {
    const onFailure = vi.fn();
    const outcome = await executeWithRetry(
      async () => {
        throw new Error("permanent");
      },
      { shouldRetry: () => false, onFailure },
    );
    expect(outcome.attempts).toBe(1);
    expect(outcome.error).toBeInstanceOf(Error);
    expect(onFailure).toHaveBeenCalledWith(expect.any(Error), 1, null);
  });
});

describe("delivery attempts and dead letters", () => {
  it("persists and reads timeline records", async () => {
    const attemptRows: Record<string, unknown>[] = [];
    const deadRows: Record<string, unknown>[] = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(...binds: unknown[]) {
            return {
              async run() {
                if (sql.includes("INSERT INTO delivery_attempts")) {
                  attemptRows.push({
                    id: attemptRows.length + 1,
                    task_id: binds[0],
                    channel: binds[1],
                    attempt: binds[2],
                    status: binds[3],
                    error: binds[4],
                    latency_ms: binds[5],
                    next_run_at: binds[6],
                    created_at: "2024-01-01T00:00:00.000Z",
                  });
                }
                if (sql.includes("INSERT INTO dead_letters")) {
                  deadRows.push({
                    id: deadRows.length + 1,
                    task_id: binds[0],
                    project_id: binds[1],
                    channel: binds[2],
                    payload: binds[3],
                    attempt: binds[4],
                    reason: binds[5],
                    created_at: "2024-01-01T00:00:00.000Z",
                    retried_at: null,
                  });
                }
                return { meta: { last_row_id: deadRows.length, changes: 1 } };
              },
              async all() {
                return { results: sql.includes("dead_letters") ? deadRows : attemptRows };
              },
            };
          },
        };
      },
    };
    const env = { DB: db } as unknown as Env;
    await recordDeliveryAttempt(env, {
      taskId: 7,
      channel: "slack",
      attempt: 2,
      status: "failed",
      error: "HTTP 500",
      latencyMs: 42,
    });
    const deadId = await writeDeadLetter(env, {
      taskId: 7,
      projectId: "prj_test",
      channel: "slack",
      payload: { title: "test" },
      attempt: 3,
      reason: "retry exhausted",
    });
    expect(deadId).toBe(1);
    expect(await deliveryAttemptsForTask(env, 7)).toMatchObject([{ taskId: 7, channel: "slack", latencyMs: 42 }]);
    expect(await deadLettersForTask(env, 7)).toMatchObject([
      { projectId: "prj_test", payload: { title: "test" }, reason: "retry exhausted" },
    ]);
  });
});
