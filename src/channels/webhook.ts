import type { ChannelResult, NotifyPayload } from "../types";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import { sha256Signature } from "./sign";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface WebhookConfig extends IntegrationFields {
  url?: string;
  method?: string;
  headers?: string;
  bodyTemplate?: string;
  hmacSecret?: string;
  hmacHeader?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_webhook_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  const invalid = validateHttpUrl(config.url);
  if (invalid) errors.push(`Webhook ${invalid}`);
  const method = (config.method || "POST").toUpperCase();
  if (!["POST", "PUT", "PATCH"].includes(method)) errors.push("Webhook 方法只支持 POST / PUT / PATCH");
  const headerResult = parseWebhookHeaders(config.headers);
  if (headerResult.error) errors.push(headerResult.error);
  if (config.hmacHeader && !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(config.hmacHeader)) {
    errors.push("HMAC Header 名称不正确");
  }
  return { ok: errors.length === 0, errors };
}

export function parseWebhookHeaders(value: string | undefined): { headers: Record<string, string>; error?: string } {
  if (!value?.trim()) return { headers: {} };
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return { headers: {}, error: "Header 必须是 JSON 对象" };
    const headers: Record<string, string> = {};
    for (const [name, item] of Object.entries(parsed)) {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) return { headers: {}, error: `Header 名称不正确: ${name}` };
      if (["host", "content-length"].includes(name.toLowerCase())) return { headers: {}, error: `不允许覆盖 ${name}` };
      if (typeof item !== "string" && typeof item !== "number" && typeof item !== "boolean") {
        return { headers: {}, error: `Header 值必须是字符串: ${name}` };
      }
      headers[name] = String(item);
    }
    return { headers };
  } catch {
    return { headers: {}, error: "Header 必须是有效 JSON" };
  }
}

export function renderWebhookBody(template: string | undefined, payload: NotifyPayload): string {
  if (!template?.trim()) return JSON.stringify(payload);
  const values: Record<string, string> = {
    source: payload.source,
    title: payload.title,
    content: payload.content,
    level: payload.level,
  };
  return template
    .replace(/\{\{\s*json\s*\}\}/g, JSON.stringify(payload))
    .replace(/\{\{\s*data\s*\}\}/g, JSON.stringify(payload.data))
    .replace(/\{\{\s*(source|title|content|level)\s*\}\}/g, (_match, key: string) =>
      JSON.stringify(values[key] || "").slice(1, -1),
    );
}

export async function buildWebhookRequest(
  config: WebhookConfig,
  payload: NotifyPayload,
): Promise<{ url: string; init: RequestInit }> {
  const body = payload.rendered?.content || renderWebhookBody(config.bodyTemplate, payload);
  const headers: Record<string, string> = {
    "Content-Type": payload.rendered
      ? payload.rendered.format === "json"
        ? "application/json; charset=utf-8"
        : "text/plain; charset=utf-8"
      : "application/json; charset=utf-8",
    ...parseWebhookHeaders(config.headers).headers,
  };
  if (config.hmacSecret) {
    headers[config.hmacHeader || "X-Notify-Signature-256"] = await sha256Signature(config.hmacSecret, body);
  }
  return {
    url: config.url || "",
    init: { method: (config.method || "POST").toUpperCase(), headers, body },
  };
}

export async function sendWebhook(
  config: WebhookConfig,
  ready: boolean,
  payload: NotifyPayload,
): Promise<ChannelResult> {
  if (!ready) return mockResult();
  try {
    const request = await buildWebhookRequest(config, payload);
    const response = await requestWithRetry(request.url, request.init, {
      maxAttempts: configAttempts(config.maxAttempts),
      baseMs: configBaseMs(config.baseMs),
    });
    const data = jsonRecord(response.body);
    return {
      status: "sent",
      messageId:
        response.headers.get("x-request-id") || (typeof data.id === "string" ? data.id : `http-${response.status}`),
    };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}
