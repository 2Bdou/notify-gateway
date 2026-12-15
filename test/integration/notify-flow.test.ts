import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashApiKey, hmacSecret } from "../../src/crypto";
import { handleNotify } from "../../src/notify";
import type { Env, Project } from "../../src/types";
import { notifyFixture } from "../fixtures/notify";

function integrationEnv() {
  const project: Project = {
    id: "prj_integration",
    name: "integration",
    apiKey: "integration-key",
    apiKeyHash: "",
    teamId: "team_integration",
    scopes: ["notify:send"],
    channels: ["email"],
    template: {},
    enabled: true,
    deleted: false,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  };
  const values = new Map<string, string>();
  const tasks: Record<string, unknown>[] = [];
  const statements: Array<{ sql: string; binds: unknown[] }> = [];
  const kv = {
    async get(key: string, type?: string) {
      const value = values.get(key) || null;
      return type === "json" && value ? (JSON.parse(value) as unknown) : value;
    },
    async put(key: string, value: string) {
      values.set(key, value);
    },
    async delete(key: string) {
      values.delete(key);
    },
  };
  const db = {
    prepare(sql: string) {
      return {
        bind(...binds: unknown[]) {
          return {
            async run() {
              statements.push({ sql, binds });
              if (sql.includes("INSERT INTO tasks")) {
                const row = {
                  id: tasks.length + 1,
                  project_id: binds[0],
                  team_id: binds[1],
                  source: binds[2],
                  title: binds[3],
                  content: binds[4],
                  level: binds[5],
                  data: binds[6],
                  send_status: "pending",
                  created_at: "2024-01-01T00:00:00.000Z",
                };
                tasks.push(row);
                return { meta: { last_row_id: tasks.length, changes: 1 } };
              }
              return { meta: { last_row_id: 1, changes: 1 } };
            },
            async first() {
              if (sql.includes("FROM tasks WHERE id = ?")) return tasks[Number(binds[0]) - 1] || null;
              return null;
            },
            async all() {
              return { results: [] };
            },
          };
        },
      };
    },
  };
  return { project, values, tasks, statements, env: { NOTIFY_KV: kv, DB: db } as unknown as Env };
}

async function signProject(context: ReturnType<typeof integrationEnv>) {
  const hash = await hashApiKey(hmacSecret(undefined), context.project.apiKey);
  context.project.apiKeyHash = hash;
  context.values.set(`project:${context.project.id}`, JSON.stringify(context.project));
  context.values.set(`project_key:${hash}`, context.project.id);
  return hash;
}

function request(apiKey: string, body: unknown) {
  return new Request("https://example.com/api/notify", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("notify integration flow", () => {
  it("runs API key auth, rate limits, task persistence, templates and mock channels", async () => {
    const context = integrationEnv();
    await signProject(context);
    const response = await handleNotify(
      context.env,
      request(context.project.apiKey, notifyFixture({ channel: ["email"] })),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      success: boolean;
      taskId: number;
      channels: Record<string, { mock?: boolean }>;
    };
    expect(body.success).toBe(true);
    expect(body.taskId).toBe(1);
    expect(body.channels.email?.mock).toBe(true);
    expect(context.tasks).toHaveLength(1);
    expect(context.statements.some((statement) => statement.sql.includes("delivery_attempts"))).toBe(true);
    expect(context.statements.some((statement) => statement.sql.includes("metric_events"))).toBe(true);
  });

  it("creates a delayed task without sending immediately", async () => {
    const context = integrationEnv();
    await signProject(context);
    const runAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const response = await handleNotify(context.env, request(context.project.apiKey, { ...notifyFixture(), runAt }));
    expect(response.status).toBe(202);
    const body = (await response.json()) as { status: string; scheduleId: string };
    expect(body.status).toBe("scheduled");
    expect(body.scheduleId).toMatch(/^sch_1_/);
    expect(context.statements.some((statement) => statement.sql.includes("scheduled_tasks"))).toBe(true);
    expect(context.statements.some((statement) => statement.sql.includes("delivery_attempts"))).toBe(false);
  });

  it("queues a same-minute summary batch", async () => {
    const context = integrationEnv();
    await signProject(context);
    const response = await handleNotify(
      context.env,
      request(context.project.apiKey, { ...notifyFixture(), batch: true }),
    );
    expect(response.status).toBe(202);
    const body = (await response.json()) as { status: string; level: string; batchKey: string };
    expect(body).toMatchObject({ status: "scheduled", level: "summary" });
    expect(body.batchKey).toContain(context.project.id);
    expect(context.statements.some((statement) => statement.sql.includes("notification_batches"))).toBe(true);
  });

  it("returns a contract-shaped validation error", async () => {
    const context = integrationEnv();
    await signProject(context);
    const response = await handleNotify(context.env, request(context.project.apiKey, { title: "missing source" }));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { success: boolean; error: string; errors: Array<{ field: string }> };
    expect(body.success).toBe(false);
    expect(body.error).toBe("validation failed");
    expect(body.errors.some((error) => error.field === "source")).toBe(true);
  });
});
