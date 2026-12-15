import { DEFAULT_TEAM_ID } from "../auth/team";
import { generateApiKey, newId } from "../crypto";
import { maskKey } from "../projects";
import type { Env } from "../types";
import type { WebhookEndpoint, WebhookEndpointInput, WebhookProvider } from "./types";
import { isWebhookProvider } from "./types";

export async function listWebhookEndpoints(
  env: Env,
  provider?: WebhookProvider,
  enabledOnly = false,
): Promise<WebhookEndpoint[]> {
  const conditions: string[] = [];
  const binds: unknown[] = [];
  if (env.TEAM_ID) {
    conditions.push("team_id = ?");
    binds.push(env.TEAM_ID);
  }
  if (provider) {
    conditions.push("provider = ?");
    binds.push(provider);
  }
  if (enabledOnly) conditions.push("enabled = 1");
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = await env.DB.prepare(`SELECT * FROM webhook_endpoints ${where} ORDER BY created_at DESC`)
    .bind(...binds)
    .all();
  return (rows.results || []).map(rowToEndpoint);
}

export async function getWebhookEndpoint(env: Env, id: string): Promise<WebhookEndpoint | null> {
  const condition = env.TEAM_ID ? " AND team_id = ?" : "";
  const row = await env.DB.prepare(`SELECT * FROM webhook_endpoints WHERE id = ?${condition}`)
    .bind(...(env.TEAM_ID ? [id, env.TEAM_ID] : [id]))
    .first();
  return row ? rowToEndpoint(row) : null;
}

export async function createWebhookEndpoint(env: Env, input: WebhookEndpointInput): Promise<WebhookEndpoint> {
  const now = new Date().toISOString();
  const endpoint: WebhookEndpoint = {
    id: newId("wh"),
    projectId: input.projectId,
    teamId: env.TEAM_ID || DEFAULT_TEAM_ID,
    provider: input.provider,
    name: input.name.trim(),
    secret: input.secret || generateApiKey(),
    enabled: input.enabled ?? true,
    headerMap: input.headerMap || {},
    bodyMap: input.bodyMap || {},
    createdAt: now,
    updatedAt: now,
  };
  await env.DB.prepare(
    `INSERT INTO webhook_endpoints (id, project_id, team_id, provider, name, secret, enabled, header_map, body_map, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      endpoint.id,
      endpoint.projectId,
      endpoint.teamId,
      endpoint.provider,
      endpoint.name,
      endpoint.secret,
      endpoint.enabled ? 1 : 0,
      JSON.stringify(endpoint.headerMap),
      JSON.stringify(endpoint.bodyMap),
      endpoint.createdAt,
      endpoint.updatedAt,
    )
    .run();
  return endpoint;
}

export async function updateWebhookEndpoint(
  env: Env,
  id: string,
  patch: Partial<Omit<WebhookEndpoint, "id" | "projectId" | "teamId" | "provider" | "createdAt" | "updatedAt">>,
): Promise<WebhookEndpoint | null> {
  const current = await getWebhookEndpoint(env, id);
  if (!current) return null;
  const next: WebhookEndpoint = {
    ...current,
    ...patch,
    name: patch.name === undefined ? current.name : patch.name.trim(),
    updatedAt: new Date().toISOString(),
  };
  await env.DB.prepare(
    `UPDATE webhook_endpoints SET name = ?, secret = ?, enabled = ?, header_map = ?, body_map = ?, updated_at = ? WHERE id = ? AND team_id = ?`,
  )
    .bind(
      next.name,
      next.secret,
      next.enabled ? 1 : 0,
      JSON.stringify(next.headerMap),
      JSON.stringify(next.bodyMap),
      next.updatedAt,
      id,
      current.teamId,
    )
    .run();
  return next;
}

export async function deleteWebhookEndpoint(env: Env, id: string): Promise<boolean> {
  const condition = env.TEAM_ID ? " AND team_id = ?" : "";
  const result = await env.DB.prepare(`DELETE FROM webhook_endpoints WHERE id = ?${condition}`)
    .bind(...(env.TEAM_ID ? [id, env.TEAM_ID] : [id]))
    .run();
  return Number(result.meta.changes) > 0;
}

export function publicWebhookEndpoint(endpoint: WebhookEndpoint) {
  return {
    ...endpoint,
    secret: maskKey(endpoint.secret),
    secretSet: Boolean(endpoint.secret),
    url: `/webhook/${endpoint.provider}/${endpoint.id}`,
  };
}

function rowToEndpoint(row: Record<string, unknown>): WebhookEndpoint {
  const provider = String(row.provider);
  if (!isWebhookProvider(provider)) throw new Error(`未知 Webhook Provider: ${provider}`);
  return {
    id: String(row.id),
    projectId: String(row.project_id),
    teamId: String(row.team_id || DEFAULT_TEAM_ID),
    provider,
    name: String(row.name),
    secret: String(row.secret || ""),
    enabled: Number(row.enabled) === 1,
    headerMap: parseMap(row.header_map),
    bodyMap: parseMap(row.body_map),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function parseMap(value: unknown): Record<string, string> {
  try {
    const raw: unknown = JSON.parse(String(value || "{}"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter(([, item]) => typeof item === "string")) as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
}
