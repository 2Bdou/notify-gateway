import { describe, expect, it, vi } from "vitest";
import { payloadFromTask, processDueSchedules, runScheduledNotify, scheduleNotify } from "../../src/scheduler/delayed";
import type { Env, TaskRecord } from "../../src/types";

const taskRow = {
  id: 9,
  project_id: "prj_test",
  source: "test",
  title: "delayed",
  content: "content",
  level: "success",
  data: null,
  send_status: "pending",
  created_at: "2024-01-01T00:00:00.000Z",
};

function delayedEnv(changes = 1) {
  const queue = { send: vi.fn().mockResolvedValue(undefined) };
  const kv = {
    get: vi.fn().mockResolvedValue(null),
    put: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue(undefined),
  };
  const db = {
    prepare(sql: string) {
      return {
        bind() {
          return {
            async run() {
              return { meta: { changes, last_row_id: 9 } };
            },
            async first() {
              return sql.includes("FROM tasks") ? taskRow : null;
            },
            async all() {
              return { results: [] };
            },
          };
        },
      };
    },
  };
  return { env: { DB: db, NOTIFY_KV: kv, NOTIFY_QUEUE: queue } as unknown as Env, queue };
}

describe("delayed scheduler", () => {
  it("schedules through Cloudflare Queues with delay seconds", async () => {
    const { env, queue } = delayedEnv();
    const runAt = new Date(Date.now() + 10_000);
    const id = await scheduleNotify(env, 9, runAt);
    expect(id).toMatch(/^sch_9_\d+$/);
    expect(queue.send).toHaveBeenCalledOnce();
    const [message, options] = queue.send.mock.calls[0] as [
      { scheduleId: string; taskId: number },
      { delaySeconds: number },
    ];
    expect(message).toEqual({ scheduleId: id, taskId: 9 });
    expect(options.delaySeconds).toBeGreaterThanOrEqual(0);
    expect(options.delaySeconds).toBeLessThanOrEqual(10);
  });

  it("does not execute an already claimed schedule", async () => {
    const { env } = delayedEnv(0);
    expect(await runScheduledNotify(env, "sch_9_1")).toBe(false);
    expect(await processDueSchedules(env)).toBe(0);
  });

  it("rebuilds notify payloads from task records", () => {
    const task: TaskRecord = {
      id: 9,
      projectId: "prj_test",
      source: "test",
      title: "delayed",
      content: "content",
      level: "summary",
      data: null,
      emailStatus: null,
      telegramStatus: null,
      emailMessageId: null,
      telegramMessageId: null,
      sendStatus: "pending",
      error: null,
      createdAt: "2024-01-01T00:00:00.000Z",
    };
    expect(payloadFromTask(task, ["slack"])).toMatchObject({
      level: "summary",
      channel: ["slack"],
      data: { total: 0, success: 0, failed: 0, details: [] },
    });
  });
});
