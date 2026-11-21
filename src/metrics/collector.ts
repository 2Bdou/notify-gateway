import { DEFAULT_TEAM_ID } from "../auth/team";
import type { ChannelResult, Env } from "../types";

export const METRIC_NAMES = [
  "send_total",
  "send_latency_ms",
  "queue_depth",
  "rate_limit_hits",
  "error_by_channel",
] as const;
export type MetricName = (typeof METRIC_NAMES)[number];
export type MetricLabels = Record<string, string>;

export interface ChannelHealth {
  channel: string;
  sent: number;
  failed: number;
  averageLatencyMs: number;
}

export interface DashboardMetrics {
  sendTotal: number;
  failureRate: number;
  averageLatencyMs: number;
  queueDepth: number;
  rateLimitHits: number;
  history: Array<{ bucket: string; value: number }>;
  topErrors: Array<{ channel: string; error: string; value: number }>;
  channelHealth: ChannelHealth[];
}

export async function recordMetric(
  env: Env,
  name: MetricName,
  value: number,
  labels: MetricLabels = {},
): Promise<void> {
  if (!Number.isFinite(value) || value < 0) return;
  const teamId = labels.team || env.TEAM_ID || DEFAULT_TEAM_ID;
  const normalized = normalizeLabels({ ...labels, team: teamId });
  const labelValues = Object.values(normalized);
  try {
    await env.ANALYTICS?.writeDataPoint({
      blobs: [name, ...labelValues],
      doubles: [value],
      indexes: [teamId],
    });
  } catch {
    void 0;
  }
  try {
    await env.DB.prepare("INSERT INTO metric_events (team_id, name, value, labels) VALUES (?, ?, ?, ?)")
      .bind(teamId, name, value, JSON.stringify(normalized))
      .run();
  } catch {
    return;
  }
}

export async function recordSendResult(
  env: Env,
  channel: string,
  result: ChannelResult,
  latencyMs: number,
): Promise<void> {
  await Promise.all([
    recordMetric(env, "send_total", 1, { channel, status: result.status }),
    recordMetric(env, "send_latency_ms", Math.max(0, latencyMs), { channel }),
  ]);
  if (result.status === "failed")
    await recordMetric(env, "error_by_channel", 1, { channel, error: (result.error || "unknown").slice(0, 120) });
}

export async function recordRateLimitHit(env: Env, dimension: string): Promise<void> {
  await recordMetric(env, "rate_limit_hits", 1, { dimension });
}

export async function recordQueueDepth(env: Env, depth: number): Promise<void> {
  await recordMetric(env, "queue_depth", Math.max(0, depth), {});
}

export async function dashboardMetrics(env: Env, teamId: string, hours = 24): Promise<DashboardMetrics> {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  const [summaryRows, historyRows, errorRows, queueRow] = await Promise.all([
    env.DB.prepare(
      `SELECT name, labels, SUM(value) AS total, AVG(value) AS average, COUNT(*) AS samples FROM metric_events
       WHERE team_id = ? AND created_at >= ? GROUP BY name, labels`,
    )
      .bind(teamId, since)
      .all(),
    env.DB.prepare(
      `SELECT strftime('%Y-%m-%dT%H:00:00Z', created_at) AS bucket, SUM(value) AS total
       FROM metric_events WHERE team_id = ? AND name = 'send_total' AND created_at >= ?
       GROUP BY bucket ORDER BY bucket ASC`,
    )
      .bind(teamId, since)
      .all(),
    env.DB.prepare(
      `SELECT labels, SUM(value) AS total FROM metric_events
       WHERE team_id = ? AND name = 'error_by_channel' AND created_at >= ?
       GROUP BY labels ORDER BY total DESC LIMIT 10`,
    )
      .bind(teamId, since)
      .all(),
    env.DB.prepare(
      "SELECT value FROM metric_events WHERE team_id = ? AND name = 'queue_depth' ORDER BY created_at DESC, id DESC LIMIT 1",
    )
      .bind(teamId)
      .first<{ value: number }>(),
  ]);
  const health = new Map<string, ChannelHealth>();
  let sendTotal = 0;
  let failures = 0;
  let rateLimitHits = 0;
  let latencySum = 0;
  let latencyCount = 0;
  for (const row of summaryRows.results || []) {
    const name = String(row.name);
    const labels = parseLabels(row.labels);
    const total = Number(row.total || 0);
    if (name === "send_total") {
      sendTotal += total;
      const channel = labels.channel || "unknown";
      const current = health.get(channel) || { channel, sent: 0, failed: 0, averageLatencyMs: 0 };
      if (labels.status === "failed") {
        current.failed += total;
        failures += total;
      } else if (labels.status === "sent") {
        current.sent += total;
      }
      health.set(channel, current);
    } else if (name === "send_latency_ms") {
      latencySum += Number(row.average || 0) * Number(row.samples || 0);
      latencyCount += Number(row.samples || 0);
      const channel = labels.channel || "unknown";
      const current = health.get(channel) || { channel, sent: 0, failed: 0, averageLatencyMs: 0 };
      current.averageLatencyMs = Number(row.average || 0);
      health.set(channel, current);
    } else if (name === "rate_limit_hits") {
      rateLimitHits += total;
    }
  }
  return {
    sendTotal,
    failureRate: sendTotal ? failures / sendTotal : 0,
    averageLatencyMs: latencyCount ? latencySum / latencyCount : 0,
    queueDepth: Number(queueRow?.value || 0),
    rateLimitHits,
    history: (historyRows.results || []).map((row) => ({ bucket: String(row.bucket), value: Number(row.total || 0) })),
    topErrors: (errorRows.results || []).map((row) => {
      const labels = parseLabels(row.labels);
      return { channel: labels.channel || "unknown", error: labels.error || "unknown", value: Number(row.total || 0) };
    }),
    channelHealth: [...health.values()].sort((a, b) => a.channel.localeCompare(b.channel)),
  };
}

export async function prometheusMetrics(env: Env, teamId?: string): Promise<string> {
  const condition = teamId ? "WHERE team_id = ?" : "";
  const rows = await env.DB.prepare(
    `SELECT team_id, name, labels, SUM(value) AS total FROM metric_events ${condition}
     GROUP BY team_id, name, labels ORDER BY name, team_id`,
  )
    .bind(...(teamId ? [teamId] : []))
    .all();
  const lines = [
    "# HELP send_total Notification send results",
    "# TYPE send_total counter",
    "# HELP send_latency_ms Notification send latency in milliseconds",
    "# TYPE send_latency_ms gauge",
    "# HELP queue_depth Scheduled tasks waiting for execution",
    "# TYPE queue_depth gauge",
    "# HELP rate_limit_hits Rate limit rejections",
    "# TYPE rate_limit_hits counter",
    "# HELP error_by_channel Errors grouped by channel and message",
    "# TYPE error_by_channel counter",
  ];
  for (const row of rows.results || []) {
    const name = String(row.name);
    if (!(METRIC_NAMES as readonly string[]).includes(name)) continue;
    const labels = { ...parseLabels(row.labels), team: String(row.team_id) };
    const labelText = Object.entries(labels)
      .map(([key, value]) => `${sanitizeLabelName(key)}="${escapeLabelValue(value)}"`)
      .join(",");
    lines.push(`${name}{${labelText}} ${Number(row.total || 0)}`);
  }
  return `${lines.join("\n")}\n`;
}

function normalizeLabels(labels: MetricLabels): MetricLabels {
  return Object.fromEntries(
    Object.entries(labels)
      .filter(([, value]) => value)
      .map(([key, value]) => [key.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40), value.slice(0, 120)]),
  );
}

function parseLabels(value: unknown): MetricLabels {
  try {
    const raw: unknown = JSON.parse(String(value || "{}"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, item]) => typeof item === "string")) as MetricLabels;
  } catch {
    return {};
  }
}

function sanitizeLabelName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_]/g, "_");
}

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/"/g, '\\"');
}
