import type { Channel, Level, NotifyPayload } from "../types";

export const WEBHOOK_PROVIDERS = ["github", "gitlab", "gitea", "drone", "argocd", "custom"] as const;
export type WebhookProvider = (typeof WEBHOOK_PROVIDERS)[number];

export interface WebhookEndpoint {
  id: string;
  projectId: string;
  teamId: string;
  provider: WebhookProvider;
  name: string;
  secret: string;
  enabled: boolean;
  headerMap: Record<string, string>;
  bodyMap: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookEndpointInput {
  projectId: string;
  provider: WebhookProvider;
  name: string;
  secret?: string;
  enabled?: boolean;
  headerMap?: Record<string, string>;
  bodyMap?: Record<string, string>;
}

export interface WebhookTransformInput {
  payload: unknown;
  headers: Headers;
  endpoint?: WebhookEndpoint;
}

export type WebhookTransformer = (input: WebhookTransformInput) => NotifyPayload;

export function isWebhookProvider(value: unknown): value is WebhookProvider {
  return typeof value === "string" && (WEBHOOK_PROVIDERS as readonly string[]).includes(value);
}

export function emptyNotifyData(level: Level = "success") {
  const status = level === "failed" ? "failed" : level === "partial" ? "partial" : "success";
  return {
    total: 1,
    success: status === "success" ? 1 : 0,
    failed: status === "failed" ? 1 : 0,
    details: [{ id: "webhook", name: "Webhook", status: status as "success" | "failed" | "partial" }],
  };
}

export function defaultChannels(): Channel[] {
  return [];
}
