import type { Channel } from "./channels/names";

export type { Channel };
export type Level = "success" | "partial" | "failed" | "summary";
export type ChannelStatus = "pending" | "sent" | "failed" | "skipped";
export type SendStatus = "pending" | "sent" | "partial" | "failed";
export type AccountStatus = "success" | "failed" | "partial";
export type ApiScope = "team:read" | "project:write" | "notify:send" | "settings:manage";

export interface ScheduledQueueMessage {
  scheduleId: string;
  taskId: number;
}

export interface Env {
  NOTIFY_KV: KVNamespace;
  DB: D1Database;
  TEAM_ID?: string;
  NOTIFY_QUEUE?: Queue<ScheduledQueueMessage>;
  ANALYTICS?: AnalyticsEngineDataset;
  METRICS_TOKEN?: string;
  ALERT_PROJECT_ID?: string;
  JWT_SECRET?: string;
  KEY_HMAC_SECRET?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  SMTP_FROM?: string;
  SMTP_TO?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  APP_NAME?: string;
  RATE_LIMIT_IP?: string;
  RATE_LIMIT_PROJECT?: string;
  RATE_LIMIT_WEBHOOK_IP?: string;
  RATE_LIMIT_WEBHOOK_PROJECT?: string;
  RATE_LIMIT_WEBHOOK_PROVIDER?: string;
}

export interface AccountDetail {
  id: string;
  name: string;
  status: AccountStatus;
  error?: string;
  message?: string;
}

export interface NotifyData {
  total: number;
  success: number;
  failed: number;
  details: AccountDetail[];
}

export interface RenderedPayload {
  name: string;
  format: "text" | "html" | "json";
  content: string;
}

export interface NotifyPayload {
  source: string;
  title: string;
  content: string;
  level: Level;
  channel: Channel[];
  data: NotifyData;
  rendered?: RenderedPayload;
}

export interface Project {
  id: string;
  name: string;
  apiKey: string;
  apiKeyHash: string;
  teamId: string;
  scopes: ApiScope[];
  channels: Channel[];
  template: Partial<Record<Channel, string>>;
  enabled: boolean;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TaskRecord {
  id: number;
  projectId: string;
  teamId: string;
  source: string;
  title: string;
  content: string;
  level: Level;
  data: NotifyData | null;
  emailStatus: ChannelStatus | null;
  telegramStatus: ChannelStatus | null;
  emailMessageId: string | null;
  telegramMessageId: string | null;
  sendStatus: SendStatus;
  error: string | null;
  createdAt: string;
}

export interface ChannelResult {
  status: ChannelStatus;
  messageId?: string;
  error?: string;
  mock?: boolean;
}

export interface AdminSession {
  email: string;
  iat: number;
  exp: number;
}
