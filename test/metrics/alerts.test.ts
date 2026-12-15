import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as CollectorModule from "../../src/metrics/collector";

vi.mock("../../src/notify", () => ({ dispatchPayload: vi.fn().mockResolvedValue({}) }));
vi.mock("../../src/projects", () => ({ listProjects: vi.fn() }));
vi.mock("../../src/tasks", () => ({ insertTask: vi.fn().mockResolvedValue(99) }));
vi.mock("../../src/metrics/collector", async (importOriginal) => {
  const actual = await importOriginal<typeof CollectorModule>();
  return { ...actual, dashboardMetrics: vi.fn() };
});

import { dispatchPayload } from "../../src/notify";
import { listProjects } from "../../src/projects";
import { dashboardMetrics } from "../../src/metrics/collector";
import { evaluateThresholds, runAlertChecks } from "../../src/metrics/alerts";
import type { Project } from "../../src/types";

const alertProject: Project = {
  id: "prj_alerts",
  name: "内部告警项目",
  apiKey: "key",
  apiKeyHash: "hash",
  teamId: "team_a",
  scopes: ["notify:send"],
  channels: ["email"],
  template: {},
  enabled: true,
  deleted: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listProjects).mockResolvedValue([alertProject]);
});

describe("metric alerts", () => {
  it("evaluates failure, latency and queue thresholds", () => {
    expect(evaluateThresholds({ failureRate: 0.06, averageLatencyMs: 6000, queueDepth: 1001 })).toHaveLength(3);
    expect(evaluateThresholds({ failureRate: 0.05, averageLatencyMs: 5000, queueDepth: 1000 })).toHaveLength(0);
  });

  it("sends alerts to the internal project and applies cooldown", async () => {
    vi.mocked(dashboardMetrics).mockResolvedValue({
      sendTotal: 100,
      failureRate: 0.1,
      averageLatencyMs: 6000,
      queueDepth: 1001,
      rateLimitHits: 0,
      history: [],
      topErrors: [],
      channelHealth: [],
    });
    const values = new Map<string, string>();
    const env = {
      ALERT_PROJECT_ID: alertProject.id,
      NOTIFY_KV: {
        async get(key: string) {
          return values.get(key) || null;
        },
        async put(key: string, value: string) {
          values.set(key, value);
        },
      },
    } as never;
    const violations = await runAlertChecks(env, "team_a");
    expect(violations).toHaveLength(3);
    expect(dispatchPayload).toHaveBeenCalledTimes(3);
    expect(vi.mocked(dispatchPayload).mock.calls[0]?.[2]).toMatchObject({ source: "monitoring", level: "failed" });
    expect(values.size).toBe(3);

    await runAlertChecks(env, "team_a");
    expect(dispatchPayload).toHaveBeenCalledTimes(3);
  });

  it("does not send when all thresholds are healthy", async () => {
    vi.mocked(dashboardMetrics).mockResolvedValue({
      sendTotal: 10,
      failureRate: 0,
      averageLatencyMs: 100,
      queueDepth: 0,
      rateLimitHits: 0,
      history: [],
      topErrors: [],
      channelHealth: [],
    });
    expect(await runAlertChecks({} as never, "team_a")).toEqual([]);
    expect(dispatchPayload).not.toHaveBeenCalled();
  });
});
