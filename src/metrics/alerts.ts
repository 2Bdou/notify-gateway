import { dispatchPayload } from "../notify";
import { listProjects } from "../projects";
import { insertTask } from "../tasks";
import type { Env, NotifyPayload, Project } from "../types";
import { dashboardMetrics } from "./collector";

export interface AlertViolation {
  rule: "failure_rate" | "latency" | "queue_depth";
  message: string;
  value: number;
  threshold: number;
}

export function evaluateThresholds(input: {
  failureRate: number;
  averageLatencyMs: number;
  queueDepth: number;
}): AlertViolation[] {
  const violations: AlertViolation[] = [];
  if (input.failureRate > 0.05)
    violations.push({ rule: "failure_rate", message: "通知失败率超过 5%", value: input.failureRate, threshold: 0.05 });
  if (input.averageLatencyMs > 5000)
    violations.push({
      rule: "latency",
      message: "通知平均延迟超过 5 秒",
      value: input.averageLatencyMs,
      threshold: 5000,
    });
  if (input.queueDepth > 1000)
    violations.push({
      rule: "queue_depth",
      message: "调度队列积压超过 1000",
      value: input.queueDepth,
      threshold: 1000,
    });
  return violations;
}

export async function runAlertChecks(env: Env, teamId: string): Promise<AlertViolation[]> {
  const metrics = await dashboardMetrics(env, teamId, 1);
  const violations = evaluateThresholds(metrics);
  if (!violations.length) return [];
  const project = await alertProject(env, teamId);
  if (!project) return violations;
  for (const violation of violations) {
    const cooldownKey = `metrics:alert:${teamId}:${violation.rule}`;
    if (await env.NOTIFY_KV.get(cooldownKey)) continue;
    const payload = alertPayload(project, teamId, violation);
    const taskId = await insertTask(env, project.id, payload, { sendStatus: "pending" });
    await dispatchPayload(env, project, payload, taskId);
    await env.NOTIFY_KV.put(cooldownKey, new Date().toISOString(), { expirationTtl: 900 });
  }
  return violations;
}

export async function runAllAlertChecks(env: Env): Promise<number> {
  const rows = await env.DB.prepare("SELECT id FROM teams WHERE deleted = 0").all<{ id: string }>();
  let count = 0;
  for (const row of rows.results || []) {
    count += (await runAlertChecks(env, row.id)).length;
  }
  return count;
}

function alertPayload(project: Project, teamId: string, violation: AlertViolation): NotifyPayload {
  return {
    source: "monitoring",
    title: `监控告警 · ${violation.rule}`,
    content: `${violation.message}。当前值 ${violation.value}，阈值 ${violation.threshold}，团队 ${teamId}。`,
    level: "failed",
    channel: project.channels,
    data: {
      total: 1,
      success: 0,
      failed: 1,
      details: [{ id: violation.rule, name: "阈值告警", status: "failed", error: violation.message }],
    },
  };
}

async function alertProject(env: Env, teamId: string): Promise<Project | null> {
  const projects = await listProjects({ ...env, TEAM_ID: teamId });
  const byId = env.ALERT_PROJECT_ID ? projects.find((project) => project.id === env.ALERT_PROJECT_ID) : undefined;
  return byId || projects.find((project) => ["内部告警项目", "Internal Alerts"].includes(project.name)) || null;
}
