import { insertTask } from "../tasks";
import { dispatchPayload } from "../notify";
import { recordRateLimitHit } from "../metrics/collector";
import { getProject } from "../projects";
import { clientIp, consumeRateLimit } from "../rate-limit";
import type { Env, Project } from "../types";
import { validateNotifyPayload } from "../validate";
import { verifyWebhookSignature } from "./signatures";
import { listWebhookEndpoints } from "./store";
import { sampleWebhookPayload, transformWebhook, extractJsonPath } from "./transformers";
import type { WebhookEndpoint } from "./types";
import { isWebhookProvider } from "./types";

const BODY_MAX = 1_000_000;
const MAPPABLE_FIELDS = ["source", "title", "content", "level"] as const;

export async function handleInboundWebhook(
  env: Env,
  request: Request,
  providerName: string,
  endpointId?: string,
): Promise<Response> {
  if (!isWebhookProvider(providerName)) return webhookJson({ success: false, error: "unknown provider" }, 404);
  const provider = providerName;
  const limits = webhookRateLimits(env);
  const ip = clientIp(request);
  const ipLimit = await consumeRateLimit(env.NOTIFY_KV, `webhook:ip:${ip}`, limits.ip);
  if (!ipLimit.allowed) {
    await recordRateLimitHit(env, "webhook:ip");
    return rateLimited("ip", ipLimit.retryAfter);
  }
  const providerLimit = await consumeRateLimit(env.NOTIFY_KV, `webhook:provider:${provider}`, limits.provider);
  if (!providerLimit.allowed) {
    await recordRateLimitHit(env, "webhook:provider");
    return rateLimited("provider", providerLimit.retryAfter);
  }

  const endpoints = await listWebhookEndpoints(env, provider, true);
  const url = new URL(request.url);
  const selected = endpointId || url.searchParams.get("endpoint") || request.headers.get("x-notify-endpoint");
  const endpoint = selected ? endpoints.find((item) => item.id === selected) : endpoints[0];
  if (!endpoint) return webhookJson({ success: false, error: "no enabled webhook endpoint" }, 404);
  const project = await getProject(env, endpoint.projectId);
  if (!project || !project.enabled) return webhookJson({ success: false, error: "project is unavailable" }, 403);
  const projectLimit = await consumeRateLimit(env.NOTIFY_KV, `webhook:project:${project.id}`, limits.project);
  if (!projectLimit.allowed) {
    await recordRateLimitHit(env, "webhook:project");
    return rateLimited("project", projectLimit.retryAfter);
  }

  if (Number(request.headers.get("content-length") || 0) > BODY_MAX) {
    return webhookJson({ success: false, error: "payload too large" }, 413);
  }
  const rawBody = await request.text();
  if (rawBody.length > BODY_MAX) return webhookJson({ success: false, error: "payload too large" }, 413);
  if (!(await verifyWebhookSignature(provider, endpoint.secret, request.headers, rawBody))) {
    return webhookJson({ success: false, error: "invalid webhook signature" }, 401);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return webhookJson({ success: false, error: "invalid JSON" }, 400);
  }
  return dispatchWebhookPayload(env, endpoint, project, payload, request.headers);
}

export async function dispatchWebhookPayload(
  env: Env,
  endpoint: WebhookEndpoint,
  project: Project,
  payload: unknown,
  headers: Headers,
): Promise<Response> {
  env.TEAM_ID = project.teamId;
  try {
    const mapped = mappedFields(payload, headers, endpoint);
    const sourcePayload = endpoint.provider === "custom" && isRecord(payload) ? { ...payload, ...mapped } : payload;
    const transformed = transformWebhook(endpoint.provider, { payload: sourcePayload, headers, endpoint });
    const parsed = validateNotifyPayload({ ...transformed, ...mapped });
    if (!parsed.ok)
      return webhookJson({ success: false, error: "transformed payload is invalid", errors: parsed.errors }, 400);
    const taskId = await insertTask(env, project.id, parsed.value, { sendStatus: "pending" });
    const outcome = await dispatchPayload(env, project, parsed.value, taskId);
    return webhookJson({
      success: outcome.sendStatus !== "failed",
      taskId,
      projectId: project.id,
      provider: endpoint.provider,
      endpointId: endpoint.id,
      channels: Object.fromEntries(Object.entries(outcome.channels).map(([channel, result]) => [channel, result])),
    });
  } catch (error) {
    return webhookJson({ success: false, error: error instanceof Error ? error.message : String(error) }, 400);
  }
}

export async function testWebhookEndpoint(env: Env, endpoint: WebhookEndpoint): Promise<Response> {
  const project = await getProject(env, endpoint.projectId);
  if (!project || !project.enabled) return webhookJson({ success: false, error: "project is unavailable" }, 403);
  const headers = new Headers({ "x-github-event": "push", "x-gitea-event": "push", "x-gitlab-event": "Push Hook" });
  return dispatchWebhookPayload(env, endpoint, project, sampleWebhookPayload(endpoint.provider), headers);
}

export function mappedFields(
  payload: unknown,
  headers: Headers,
  endpoint: WebhookEndpoint,
): Partial<Record<(typeof MAPPABLE_FIELDS)[number], string>> {
  const mapped: Partial<Record<(typeof MAPPABLE_FIELDS)[number], string>> = {};
  for (const field of MAPPABLE_FIELDS) {
    const headerName = endpoint.headerMap[field];
    if (headerName) {
      const value = headers.get(headerName);
      if (value) mapped[field] = value;
    }
    const path = endpoint.bodyMap[field];
    if (path) {
      const value = extractJsonPath(payload, path);
      if (value !== undefined && value !== null)
        mapped[field] = typeof value === "string" ? value : JSON.stringify(value);
    }
  }
  return mapped;
}

export function webhookRateLimits(env: Env): { ip: number; project: number; provider: number } {
  return {
    ip: clamp(env.RATE_LIMIT_WEBHOOK_IP, 120),
    project: clamp(env.RATE_LIMIT_WEBHOOK_PROJECT, 240),
    provider: clamp(env.RATE_LIMIT_WEBHOOK_PROVIDER, 300),
  };
}

function rateLimited(dimension: string, retryAfter: number): Response {
  return webhookJson({ success: false, error: `rate limited (${dimension})` }, 429, {
    "Retry-After": String(retryAfter),
  });
}

function webhookJson(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function clamp(value: string | undefined, fallback: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(10_000, Math.max(1, Math.floor(number))) : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
