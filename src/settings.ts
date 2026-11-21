import { DEFAULT_TEAM_ID } from "./auth/team";
import { integrationRegistry } from "./channels/integrations";
import { CHANNEL_LABELS, EXTENDED_CHANNELS } from "./channels/names";
import type { ExtendedChannel } from "./channels/names";
import { CHANNEL_SETTING_FIELDS, integrationEnvKey } from "./channels/settings-schema";
import type { IntegrationFields } from "./channels/types";
import { validateHttpUrl } from "./channels/http";
import { maskKey } from "./projects";
import type { Channel, Env } from "./types";
import { validatePublicHost } from "./notify-url";
import { sanitizeEmail, sanitizeFromAddress, validSmtpHost, validSmtpPort, validTelegramChatId } from "./validate";

export const SETTINGS_KEY = "settings:channels";

export interface SmtpFields {
  host: string;
  port: string;
  user: string;
  password?: string;
  from: string;
  to: string;
}

export interface TelegramFields {
  botToken?: string;
  chatId: string;
}

export interface IntegrationPatch {
  fields: IntegrationFields;
  clear: string[];
}

export interface StoredSettings {
  smtp: SmtpFields;
  telegram: TelegramFields;
  integrations: Partial<Record<ExtendedChannel, IntegrationFields>>;
  publicHost: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface SettingsPatch {
  smtp?: Partial<SmtpFields> & { clearPassword?: boolean };
  telegram?: Partial<TelegramFields> & { clearToken?: boolean };
  integrations?: Partial<Record<ExtendedChannel, IntegrationPatch>>;
  publicHost?: string;
  updatedBy?: string;
}

export interface SmtpConfig {
  host: string;
  port: string;
  user: string;
  password: string;
  from: string;
  to: string;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
}

export interface ChannelConfig {
  smtp: SmtpConfig;
  telegram: TelegramConfig;
  smtpReady: boolean;
  telegramReady: boolean;
  integrations: Record<ExtendedChannel, IntegrationFields>;
  integrationReady: Record<ExtendedChannel, boolean>;
}

export interface PublicIntegration {
  fields: Record<string, string>;
  secretSet: Record<string, boolean>;
  ready: boolean;
}

export interface PublicSettings {
  smtp: {
    host: string;
    port: string;
    user: string;
    from: string;
    to: string;
    passwordSet: boolean;
    password: string;
  };
  telegram: {
    chatId: string;
    tokenSet: boolean;
    botToken: string;
  };
  integrations: Record<ExtendedChannel, PublicIntegration>;
  publicHost: string;
  smtpReady: boolean;
  telegramReady: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export function emptyStored(): StoredSettings {
  return {
    smtp: { host: "", port: "", user: "", from: "", to: "" },
    telegram: { chatId: "" },
    integrations: {},
    publicHost: "",
  };
}

export function envFallback(env: Env): StoredSettings {
  const integrations = Object.fromEntries(
    EXTENDED_CHANNELS.map((channel) => {
      const fields: IntegrationFields = {};
      for (const field of CHANNEL_SETTING_FIELDS[channel]) {
        const value = environmentValue(env, integrationEnvKey(channel, field.key));
        if (value) fields[field.key] = value;
        else if (field.defaultValue !== undefined) fields[field.key] = field.defaultValue;
      }
      return [channel, fields];
    }),
  ) as Record<ExtendedChannel, IntegrationFields>;
  return {
    smtp: {
      host: env.SMTP_HOST || "",
      port: env.SMTP_PORT || "",
      user: env.SMTP_USER || "",
      password: env.SMTP_PASSWORD || "",
      from: env.SMTP_FROM || "",
      to: env.SMTP_TO || "",
    },
    telegram: {
      botToken: env.TELEGRAM_BOT_TOKEN || "",
      chatId: env.TELEGRAM_CHAT_ID || "",
    },
    integrations,
    publicHost: "",
  };
}

export function applySettingsPatch(stored: StoredSettings, patch: SettingsPatch): StoredSettings {
  const smtp = { ...stored.smtp };
  const telegram = { ...stored.telegram };
  const integrations = Object.fromEntries(
    Object.entries(stored.integrations).map(([channel, fields]) => [channel, { ...fields }]),
  ) as Partial<Record<ExtendedChannel, IntegrationFields>>;
  if (patch.smtp) {
    if (patch.smtp.host !== undefined) smtp.host = patch.smtp.host.trim();
    if (patch.smtp.port !== undefined) smtp.port = patch.smtp.port.trim();
    if (patch.smtp.user !== undefined) smtp.user = patch.smtp.user.trim();
    if (patch.smtp.from !== undefined) smtp.from = patch.smtp.from.trim();
    if (patch.smtp.to !== undefined) smtp.to = patch.smtp.to.trim();
    if (patch.smtp.clearPassword) smtp.password = "";
    else if (patch.smtp.password !== undefined && patch.smtp.password !== "") {
      smtp.password = patch.smtp.password.trim();
    }
  }
  if (patch.telegram) {
    if (patch.telegram.chatId !== undefined) telegram.chatId = patch.telegram.chatId.trim();
    if (patch.telegram.clearToken) telegram.botToken = "";
    else if (patch.telegram.botToken !== undefined && patch.telegram.botToken !== "") {
      telegram.botToken = patch.telegram.botToken;
    }
  }
  if (patch.integrations) {
    for (const channel of EXTENDED_CHANNELS) {
      const channelPatch = patch.integrations[channel];
      if (!channelPatch) continue;
      const current = { ...integrations[channel] };
      for (const field of CHANNEL_SETTING_FIELDS[channel]) {
        const value = channelPatch.fields[field.key];
        if (value === undefined) continue;
        if (field.secret && value === "") continue;
        current[field.key] = value.trim();
      }
      for (const key of channelPatch.clear) {
        if (CHANNEL_SETTING_FIELDS[channel].some((field) => field.key === key)) current[key] = "";
      }
      integrations[channel] = current;
    }
  }
  return {
    smtp,
    telegram,
    integrations,
    publicHost: patch.publicHost !== undefined ? patch.publicHost.trim() : stored.publicHost || "",
    updatedAt: new Date().toISOString(),
    updatedBy: patch.updatedBy || stored.updatedBy,
  };
}

export function resolveChannelConfig(stored: StoredSettings | null, env: Env): ChannelConfig {
  const fallback = envFallback(env);
  const smtpPassword =
    stored && stored.smtp.password !== undefined ? stored.smtp.password : fallback.smtp.password || "";
  const botToken =
    stored && stored.telegram.botToken !== undefined ? stored.telegram.botToken : fallback.telegram.botToken || "";

  const smtp: SmtpConfig = {
    host: pick(stored?.smtp.host, fallback.smtp.host),
    port: pick(stored?.smtp.port, fallback.smtp.port) || "587",
    user: pick(stored?.smtp.user, fallback.smtp.user),
    password: smtpPassword.trim(),
    from: pick(stored?.smtp.from, fallback.smtp.from),
    to: pick(stored?.smtp.to, fallback.smtp.to),
  };
  if (!smtp.from) smtp.from = smtp.user;
  if (!smtp.to) smtp.to = smtp.user;

  const telegram: TelegramConfig = {
    botToken,
    chatId: pick(stored?.telegram.chatId, fallback.telegram.chatId),
  };
  const integrations = Object.fromEntries(
    EXTENDED_CHANNELS.map((channel) => {
      const fields: IntegrationFields = {};
      const storedFields = stored?.integrations[channel];
      for (const field of CHANNEL_SETTING_FIELDS[channel]) {
        const fallbackValue = fallback.integrations[channel][field.key] || "";
        const storedValue = storedFields?.[field.key];
        fields[field.key] = field.secret
          ? storedValue !== undefined
            ? storedValue
            : fallbackValue
          : pick(storedValue, fallbackValue);
      }
      return [channel, fields];
    }),
  ) as Record<ExtendedChannel, IntegrationFields>;
  const integrationReady = Object.fromEntries(
    EXTENDED_CHANNELS.map((channel) => [
      channel,
      integrationRegistry[channel].validateConfig(integrations[channel]).ok,
    ]),
  ) as Record<ExtendedChannel, boolean>;

  return {
    smtp,
    telegram,
    smtpReady: Boolean(smtp.host && smtp.user && smtp.password),
    telegramReady: Boolean(telegram.botToken && telegram.chatId),
    integrations,
    integrationReady,
  };
}

export function publicSettings(stored: StoredSettings | null, env: Env): PublicSettings {
  const resolved = resolveChannelConfig(stored, env);
  const passwordSet = Boolean(resolved.smtp.password);
  const tokenSet = Boolean(resolved.telegram.botToken);
  const integrations = Object.fromEntries(
    EXTENDED_CHANNELS.map((channel) => {
      const fields: Record<string, string> = {};
      const secretSet: Record<string, boolean> = {};
      for (const field of CHANNEL_SETTING_FIELDS[channel]) {
        const value = resolved.integrations[channel][field.key] || "";
        secretSet[field.key] = Boolean(field.secret && value);
        fields[field.key] = field.secret ? (value ? maskKey(value) : "") : value;
      }
      return [channel, { fields, secretSet, ready: resolved.integrationReady[channel] }];
    }),
  ) as Record<ExtendedChannel, PublicIntegration>;
  return {
    smtp: {
      host: resolved.smtp.host,
      port: resolved.smtp.port,
      user: resolved.smtp.user,
      from: resolved.smtp.from,
      to: resolved.smtp.to,
      passwordSet,
      password: passwordSet ? maskKey(resolved.smtp.password) : "",
    },
    telegram: {
      chatId: resolved.telegram.chatId,
      tokenSet,
      botToken: tokenSet ? maskKey(resolved.telegram.botToken) : "",
    },
    integrations,
    publicHost: stored?.publicHost || "",
    smtpReady: resolved.smtpReady,
    telegramReady: resolved.telegramReady,
    updatedAt: stored?.updatedAt,
    updatedBy: stored?.updatedBy,
  };
}

export function validateSettingsPatch(patch: SettingsPatch): string | null {
  if (patch.smtp) {
    if (patch.smtp.host !== undefined && !validSmtpHost(patch.smtp.host.trim())) {
      return "SMTP Host 只能是主机名，不能带协议或路径";
    }
    if (patch.smtp.port !== undefined && !validSmtpPort(patch.smtp.port.trim())) {
      return "SMTP 端口只支持 465 / 587 / 2525";
    }
    if (patch.smtp.user && !sanitizeEmail(patch.smtp.user) && patch.smtp.user.includes("@")) {
      return "SMTP 用户名如果是邮箱，格式需正确";
    }
    if (patch.smtp.from !== undefined && patch.smtp.from.trim()) {
      if (!sanitizeFromAddress(patch.smtp.from)) return "SMTP From 格式不正确";
    }
    if (patch.smtp.to !== undefined && patch.smtp.to.trim()) {
      if (!sanitizeEmail(patch.smtp.to)) return "SMTP To 必须是有效邮箱";
    }
  }
  if (patch.telegram?.chatId !== undefined && !validTelegramChatId(patch.telegram.chatId.trim())) {
    return "Telegram Chat ID 只能是数字（可带负号）";
  }
  if (patch.integrations) {
    for (const channel of EXTENDED_CHANNELS) {
      const fields = patch.integrations[channel]?.fields || {};
      for (const [key, rawValue] of Object.entries(fields)) {
        const value = rawValue?.trim() || "";
        if (!value) continue;
        if (["maxAttempts", "baseMs"].includes(key)) {
          const number = Number(value);
          const maximum = key === "maxAttempts" ? 6 : 60_000;
          if (!Number.isInteger(number) || number < 1 || number > maximum)
            return `${CHANNEL_LABELS[channel]} ${key} 数值不正确`;
        }
        if (["url", "webhookUrl", "server", "homeserver", "avatarUrl", "actionUrl", "icon"].includes(key)) {
          const invalid = validateHttpUrl(value, true);
          if (invalid) return `${CHANNEL_LABELS[channel]} ${key}: ${invalid}`;
        }
        if (key === "headers") {
          try {
            const parsed: unknown = JSON.parse(value);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
              return "Webhook Header 必须是 JSON 对象";
          } catch {
            return "Webhook Header 必须是有效 JSON";
          }
        }
      }
    }
  }
  if (patch.publicHost !== undefined) {
    const hostErr = validatePublicHost(patch.publicHost);
    if (hostErr) return hostErr;
  }
  return null;
}

export function settingsKey(teamId?: string): string {
  return teamId && teamId !== DEFAULT_TEAM_ID ? `${SETTINGS_KEY}:${teamId}` : SETTINGS_KEY;
}

export async function loadStoredSettings(env: Env, teamId = env.TEAM_ID): Promise<StoredSettings | null> {
  const raw = await env.NOTIFY_KV.get(settingsKey(teamId), "json");
  if (!raw || typeof raw !== "object") return null;
  return normalizeStored(raw as Record<string, unknown>);
}

export async function saveStoredSettings(env: Env, settings: StoredSettings, teamId = env.TEAM_ID): Promise<void> {
  await env.NOTIFY_KV.put(settingsKey(teamId), JSON.stringify(settings));
}

export async function loadChannelConfig(env: Env, teamId = env.TEAM_ID): Promise<ChannelConfig> {
  return resolveChannelConfig(await loadStoredSettings(env, teamId), env);
}

export function testPayload(channel: Channel) {
  const title = `${CHANNEL_LABELS[channel]} 测试`;
  return {
    source: "notify-gateway",
    title,
    content: "这是系统设置页发出的测试消息。",
    level: "success" as const,
    channel: [channel],
    data: {
      total: 1,
      success: 1,
      failed: 0,
      details: [{ id: "settings-test", name: "系统设置", status: "success" as const }],
    },
  };
}

export function patchFromBody(body: Record<string, unknown>): SettingsPatch {
  const smtpSrc = isRecord(body.smtp) ? body.smtp : body;
  const tgSrc = isRecord(body.telegram) ? body.telegram : body;
  const smtp: SettingsPatch["smtp"] = {};
  const telegram: SettingsPatch["telegram"] = {};

  if (has(smtpSrc, "smtp_host") || has(smtpSrc, "host")) smtp.host = str(smtpSrc.smtp_host ?? smtpSrc.host);
  if (has(smtpSrc, "smtp_port") || has(smtpSrc, "port")) smtp.port = str(smtpSrc.smtp_port ?? smtpSrc.port);
  if (has(smtpSrc, "smtp_user") || has(smtpSrc, "user")) smtp.user = str(smtpSrc.smtp_user ?? smtpSrc.user);
  if (has(smtpSrc, "smtp_password") || has(smtpSrc, "password")) {
    smtp.password = str(smtpSrc.smtp_password ?? smtpSrc.password);
  }
  if (has(smtpSrc, "smtp_from") || has(smtpSrc, "from")) smtp.from = str(smtpSrc.smtp_from ?? smtpSrc.from);
  if (has(smtpSrc, "smtp_to") || has(smtpSrc, "to")) smtp.to = str(smtpSrc.smtp_to ?? smtpSrc.to);
  if (truthy(body.clear_smtp_password) || truthy(smtpSrc.clearPassword)) smtp.clearPassword = true;

  if (has(tgSrc, "telegram_bot_token") || has(tgSrc, "botToken") || has(tgSrc, "bot_token")) {
    telegram.botToken = str(tgSrc.telegram_bot_token ?? tgSrc.botToken ?? tgSrc.bot_token);
  }
  if (has(tgSrc, "telegram_chat_id") || has(tgSrc, "chatId") || has(tgSrc, "chat_id")) {
    telegram.chatId = str(tgSrc.telegram_chat_id ?? tgSrc.chatId ?? tgSrc.chat_id);
  }
  if (truthy(body.clear_telegram_token) || truthy(tgSrc.clearToken)) telegram.clearToken = true;

  const integrations: Partial<Record<ExtendedChannel, IntegrationPatch>> = {};
  const root = isRecord(body.integrations) ? body.integrations : body;
  for (const channel of EXTENDED_CHANNELS) {
    const source = isRecord(root[channel]) ? root[channel] : body;
    const fields: IntegrationFields = {};
    const clear: string[] = [];
    for (const field of CHANNEL_SETTING_FIELDS[channel]) {
      const flatKey = `${channel}_${field.key}`;
      if (has(source, flatKey) || has(source, field.key)) fields[field.key] = str(source[flatKey] ?? source[field.key]);
      if (truthy(body[`clear_${flatKey}`]) || truthy(source[`clear_${field.key}`])) clear.push(field.key);
    }
    if (Object.keys(fields).length || clear.length) integrations[channel] = { fields, clear };
  }

  const patch: SettingsPatch = { smtp, telegram, integrations };
  if (has(body, "public_host") || has(body, "publicHost")) {
    patch.publicHost = str(body.public_host ?? body.publicHost);
  }
  return patch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function has(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function pick(stored: string | undefined, fallback: string): string {
  return stored && stored.trim() ? stored.trim() : fallback;
}

function normalizeStored(raw: Record<string, unknown>): StoredSettings {
  const smtp = (raw.smtp && typeof raw.smtp === "object" ? raw.smtp : raw) as Record<string, unknown>;
  const telegram = (raw.telegram && typeof raw.telegram === "object" ? raw.telegram : {}) as Record<string, unknown>;
  const out = emptyStored();
  out.smtp.host = str(smtp.host);
  out.smtp.port = str(smtp.port);
  out.smtp.user = str(smtp.user);
  out.smtp.from = str(smtp.from);
  out.smtp.to = str(smtp.to);
  if (Object.prototype.hasOwnProperty.call(smtp, "password")) out.smtp.password = str(smtp.password);
  out.telegram.chatId = str(telegram.chatId ?? telegram.chat_id);
  if (has(telegram, "botToken") || has(telegram, "bot_token")) {
    out.telegram.botToken = str(telegram.botToken ?? telegram.bot_token);
  }
  const source = isRecord(raw.integrations) ? raw.integrations : raw;
  for (const channel of EXTENDED_CHANNELS) {
    const rawFields = source[channel];
    if (!isRecord(rawFields)) continue;
    const fields: IntegrationFields = {};
    for (const field of CHANNEL_SETTING_FIELDS[channel]) {
      if (has(rawFields, field.key)) fields[field.key] = str(rawFields[field.key]);
    }
    out.integrations[channel] = fields;
  }
  out.publicHost = str(raw.publicHost ?? raw.public_host);
  if (typeof raw.updatedAt === "string") out.updatedAt = raw.updatedAt;
  if (typeof raw.updatedBy === "string") out.updatedBy = raw.updatedBy;
  return out;
}

function environmentValue(env: Env, key: string): string {
  const value = (env as unknown as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function truthy(value: unknown): boolean {
  return value === true || value === 1 || value === "1" || value === "on" || value === "true";
}
