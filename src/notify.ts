import { CHANNELS, sendChannel } from "./channels/registry";
import { getProjectByApiKey } from "./projects";
import { recordSendResult, recordRateLimitHit } from "./metrics/collector";
import { clientIp, consumeRateLimit, rateLimits } from "./rate-limit";
import { scheduleBatch } from "./scheduler/batch";
import { scheduleNotify } from "./scheduler/delayed";
import { recordDeliveryAttempt } from "./scheduler/retry";
import { loadChannelConfig } from "./settings";
import { applyChannelTemplate } from "./template/registry";
import { insertTask, updateTaskOutcome } from "./tasks";
import type { Channel, ChannelResult, Env, NotifyPayload, Project, SendStatus } from "./types";
import { deriveSendStatus, intersectChannels, validateNotifyPayload } from "./validate";

export interface DispatchOutcome {
  taskId: number;
  projectId: string;
  channels: Partial<Record<Channel, ChannelResult>>;
  sendStatus: SendStatus;
  errors: string[];
}

export interface NotifyScheduleOptions {
  batch: boolean;
  runAt: Date | null;
}

export function parseScheduleOptions(body: Record<string, unknown>): NotifyScheduleOptions {
  const batch = body.batch === true || body.mode === "batch";
  const rawRunAt = body.runAt ?? body.run_at;
  let runAt: Date | null = null;
  if (rawRunAt !== undefined && (typeof rawRunAt === "string" || typeof rawRunAt === "number")) {
    const timestamp = new Date(rawRunAt).getTime();
    if (!Number.isFinite(timestamp)) throw new Error("runAt must be a valid date");
    if (timestamp > Date.now() + 30 * 24 * 60 * 60 * 1000) throw new Error("runAt must be within 30 days");
    runAt = new Date(timestamp);
  }
  if (batch && runAt) throw new Error("batch and runAt cannot be used together");
  return { batch, runAt };
}

export async function dispatchPayload(
  env: Env,
  project: Project,
  payload: NotifyPayload,
  taskId: number,
  attempt = 1,
): Promise<DispatchOutcome> {
  env.TEAM_ID = project.teamId;
  const active = intersectChannels(payload.channel, project.channels);
  const config = await loadChannelConfig(env);
  const channels: Partial<Record<Channel, ChannelResult>> = {};
  const errors: string[] = [];

  await Promise.all(
    CHANNELS.map(async (channel) => {
      if (!active.includes(channel)) {
        channels[channel] = { status: "skipped" };
        return;
      }
      const startedAt = Date.now();
      let result: ChannelResult;
      try {
        result = await sendChannel(channel, config, applyChannelTemplate(channel, payload, project.template));
      } catch (error) {
        result = { status: "failed", error: error instanceof Error ? error.message : String(error) };
      }
      channels[channel] = result;
      if (result.status === "failed" && result.error) errors.push(`${channel}: ${result.error}`);
      const latencyMs = Date.now() - startedAt;
      await recordSendResult(env, channel, result, latencyMs).catch(() => undefined);
      await recordDeliveryAttempt(env, {
        taskId,
        channel,
        attempt,
        status: result.status,
        error: result.error,
        latencyMs,
      }).catch(() => undefined);
    }),
  );

  const sendStatus = deriveSendStatus(
    Object.fromEntries(Object.entries(channels).map(([channel, result]) => [channel, result.status])),
  );
  await updateTaskOutcome(env, taskId, {
    emailStatus: channels.email?.status,
    telegramStatus: channels.telegram?.status,
    emailMessageId: channels.email?.messageId,
    telegramMessageId: channels.telegram?.messageId,
    sendStatus,
    error: errors.length ? errors.join("; ") : null,
  });
  return { taskId, projectId: project.id, channels, sendStatus, errors };
}

export async function handleNotify(env: Env, request: Request): Promise<Response> {
  const limits = rateLimits(env);
  const ip = clientIp(request);
  const ipLimit = await consumeRateLimit(env.NOTIFY_KV, `ip:${ip}`, limits.ip);
  if (!ipLimit.allowed) {
    await recordRateLimitHit(env, "ip");
    return json({ success: false, error: "rate limited (ip)" }, 429, {
      "Retry-After": String(ipLimit.retryAfter),
    });
  }

  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ") || !auth.slice(7).trim()) {
    return json({ success: false, error: "missing project API key" }, 401);
  }
  const apiKey = auth.slice(7).trim();
  const project = await getProjectByApiKey(env, apiKey);
  if (!project) {
    return json({ success: false, error: "invalid project API key" }, 401);
  }
  if (!project.enabled) {
    return json({ success: false, error: "project is disabled" }, 403);
  }
  if (!(project.scopes || ["notify:send"]).includes("notify:send")) {
    return json({ success: false, error: "project API key lacks notify:send scope" }, 403);
  }
  env.TEAM_ID = project.teamId;

  const projLimit = await consumeRateLimit(env.NOTIFY_KV, `project:${project.id}`, limits.project);
  if (!projLimit.allowed) {
    await recordRateLimitHit(env, "project");
    return json({ success: false, error: "rate limited (project)" }, 429, {
      "Retry-After": String(projLimit.retryAfter),
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, error: "invalid JSON" }, 400);
  }
  const parsed = validateNotifyPayload(body);
  if (!parsed.ok) {
    return json({ success: false, error: "validation failed", errors: parsed.errors }, 400);
  }

  const payload = parsed.value;
  let schedule: NotifyScheduleOptions;
  try {
    schedule = parseScheduleOptions(body as Record<string, unknown>);
  } catch (error) {
    return json({ success: false, error: error instanceof Error ? error.message : String(error) }, 400);
  }
  if (schedule.batch) {
    const batchKey = await scheduleBatch(env, project, payload);
    return json({ success: true, projectId: project.id, batchKey, status: "scheduled", level: "summary" }, 202);
  }
  const taskId = await insertTask(env, project.id, payload, { sendStatus: "pending" });
  if (schedule.runAt) {
    const scheduleId = await scheduleNotify(env, taskId, schedule.runAt);
    return json(
      {
        success: true,
        taskId,
        projectId: project.id,
        scheduleId,
        status: "scheduled",
        runAt: schedule.runAt.toISOString(),
      },
      202,
    );
  }
  const outcome = await dispatchPayload(env, project, payload, taskId);
  return json({
    success: outcome.sendStatus !== "failed",
    taskId,
    projectId: project.id,
    channels: Object.fromEntries(
      Object.entries(outcome.channels).map(([channel, result]) => [
        channel,
        { status: result.status, messageId: result.messageId, error: result.error, mock: result.mock },
      ]),
    ),
    level: payload.level,
    data: {
      total: payload.data.total,
      success: payload.data.success,
      failed: payload.data.failed,
    },
    timestamp: new Date().toISOString(),
  });
}

export function summarizePayload(payload: NotifyPayload) {
  return {
    source: payload.source,
    title: payload.title,
    level: payload.level,
    data: {
      total: payload.data.total,
      success: payload.data.success,
      failed: payload.data.failed,
    },
  };
}

function json(data: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}
