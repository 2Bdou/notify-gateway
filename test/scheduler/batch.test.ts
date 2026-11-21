import { afterEach, describe, expect, it, vi } from "vitest";
import { batchKey, flushBatch, mergeBatchPayload, minuteBucket, scheduleBatch } from "../../src/scheduler/batch";
import { notifyFixture } from "../fixtures/notify";
import type { Env, Project } from "../../src/types";

const project: Project = {
  id: "prj_batch",
  name: "batch",
  apiKey: "key",
  apiKeyHash: "hash",
  channels: ["email", "slack"],
  template: {},
  enabled: true,
  deleted: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

afterEach(() => vi.useRealTimers());

describe("notification batches", () => {
  it("buckets by minute and merges payload summaries", () => {
    const at = new Date("2024-01-01T00:00:59.000Z");
    expect(minuteBucket(at)).toBe("2024-01-01T00:00:00.000Z");
    expect(batchKey("prj_batch", at)).toBe(batchKey("prj_batch", new Date("2024-01-01T00:00:01.000Z")));
    const first = notifyFixture({ channel: ["email"] });
    const second = notifyFixture({
      channel: ["slack"],
      content: "second",
      data: { total: 2, success: 1, failed: 1, details: [] },
    });
    const merged = mergeBatchPayload(first, second);
    expect(merged.level).toBe("summary");
    expect(merged.channel).toEqual(["email", "slack"]);
    expect(merged.data).toMatchObject({ total: 3, success: 2, failed: 1 });
    expect(merged.content).toContain("second");
  });

  it("upserts a same-minute batch and deduplicates flush claims", async () => {
    vi.useFakeTimers();
    const statements: Array<{ sql: string; binds: unknown[] }> = [];
    const kv = {
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const db = {
      prepare(sql: string) {
        return {
          bind(...binds: unknown[]) {
            statements.push({ sql, binds });
            return {
              async first() {
                return null;
              },
              async run() {
                return {
                  meta: { changes: sql.includes("UPDATE notification_batches SET status = 'running'") ? 0 : 1 },
                };
              },
            };
          },
        };
      },
    };
    const env = { DB: db, NOTIFY_KV: kv } as unknown as Env;
    const key = await scheduleBatch(env, project, notifyFixture());
    expect(key).toContain("prj_batch");
    const insert = statements.find((statement) => statement.sql.includes("INSERT INTO notification_batches"));
    expect(insert?.binds[3]).toContain('"level":"summary"');
    expect(await flushBatch(env, key)).toBe(false);
  });
});
