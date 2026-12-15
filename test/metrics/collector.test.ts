import { describe, expect, it, vi } from "vitest";
import { dashboardMetrics, prometheusMetrics, recordMetric, recordSendResult } from "../../src/metrics/collector";
import type { Env } from "../../src/types";

describe("metrics collector", () => {
  it("persists to D1 even when Analytics Engine fails", async () => {
    const binds: unknown[][] = [];
    const env = {
      ANALYTICS: { writeDataPoint: vi.fn().mockRejectedValue(new Error("AE unavailable")) },
      DB: {
        prepare() {
          return {
            bind(...values: unknown[]) {
              binds.push(values);
              return {
                async run() {
                  return { meta: { changes: 1 } };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    await recordMetric(env, "send_total", 1, { channel: "slack", status: "sent" });
    await recordSendResult(env, "slack", { status: "failed", error: "HTTP 500" }, 42);
    expect(binds.some((values) => values[1] === "send_total")).toBe(true);
    expect(binds.some((values) => values[1] === "send_latency_ms")).toBe(true);
    expect(binds.some((values) => values[1] === "error_by_channel")).toBe(true);
  });

  it("aggregates dashboard health, rates and latency", async () => {
    const summary = [
      { name: "send_total", labels: '{"channel":"slack","status":"sent"}', total: 8, average: 0, samples: 8 },
      { name: "send_total", labels: '{"channel":"slack","status":"failed"}', total: 2, average: 0, samples: 2 },
      { name: "send_latency_ms", labels: '{"channel":"slack"}', total: 24000, average: 12000, samples: 2 },
      { name: "rate_limit_hits", labels: '{"dimension":"ip"}', total: 3, average: 0, samples: 3 },
    ];
    const env = {
      DB: {
        prepare(sql: string) {
          return {
            bind() {
              return {
                async all() {
                  if (sql.includes("GROUP BY name, labels")) return { results: summary };
                  if (sql.includes("strftime")) return { results: [{ bucket: "2024-01-01T00:00:00Z", total: 10 }] };
                  return { results: [{ labels: '{"channel":"slack","error":"HTTP 500"}', total: 2 }] };
                },
                async first() {
                  return { value: 5 };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    const result = await dashboardMetrics(env, "team_a");
    expect(result.sendTotal).toBe(10);
    expect(result.failureRate).toBe(0.2);
    expect(result.averageLatencyMs).toBe(12000);
    expect(result.queueDepth).toBe(5);
    expect(result.rateLimitHits).toBe(3);
    expect(result.channelHealth[0]).toMatchObject({ channel: "slack", sent: 8, failed: 2, averageLatencyMs: 12000 });
    expect(result.topErrors[0]).toMatchObject({ channel: "slack", value: 2 });
  });

  it("exports Prometheus text with escaped labels", async () => {
    const env = {
      DB: {
        prepare() {
          return {
            bind() {
              return {
                async all() {
                  return {
                    results: [
                      {
                        team_id: "team_a",
                        name: "send_total",
                        labels: '{"channel":"slack","status":"sent"}',
                        total: 4,
                      },
                      {
                        team_id: "team_a",
                        name: "error_by_channel",
                        labels: '{"channel":"slack","error":"bad\\"value\\nnext"}',
                        total: 1,
                      },
                    ],
                  };
                },
              };
            },
          };
        },
      },
    } as unknown as Env;
    const output = await prometheusMetrics(env, "team_a");
    expect(output).toContain("# TYPE send_total counter");
    expect(output).toContain('send_total{channel="slack",status="sent",team="team_a"} 4');
    expect(output).toContain('bad\\"value\\nnext');
    expect(output.endsWith("\n")).toBe(true);
  });
});
