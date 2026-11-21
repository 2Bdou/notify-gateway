import type { ChannelResult, NotifyPayload } from "../types";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface DiscordConfig extends IntegrationFields {
  webhookUrl?: string;
  username?: string;
  avatarUrl?: string;
  actionUrl?: string;
  actionLabel?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_discord_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  const invalid = validateHttpUrl(config.webhookUrl);
  if (invalid) errors.push(`Discord Webhook ${invalid}`);
  if (config.webhookUrl && !invalid) {
    const host = new URL(config.webhookUrl).hostname;
    if (host !== "discord.com" && host !== "discordapp.com" && !host.endsWith(".discord.com")) {
      errors.push("Discord Webhook 主机不正确");
    }
  }
  if (config.actionUrl) {
    const actionError = validateHttpUrl(config.actionUrl);
    if (actionError) errors.push(`Discord 按钮 ${actionError}`);
  }
  return { ok: errors.length === 0, errors };
}

export function buildDiscordMessage(payload: NotifyPayload, config: DiscordConfig = {}): Record<string, unknown> {
  const color = payload.level === "success" ? 3066993 : payload.level === "partial" ? 15844367 : 15158332;
  const body: Record<string, unknown> = {
    username: config.username || "Notify Gateway",
    embeds: [
      {
        title: payload.title,
        description: payload.content.slice(0, 4096),
        color,
        fields: [
          { name: "来源", value: payload.source, inline: true },
          { name: "成功", value: String(payload.data.success), inline: true },
          { name: "失败", value: String(payload.data.failed), inline: true },
        ],
        footer: { text: payload.level },
      },
    ],
  };
  if (config.avatarUrl) body.avatar_url = config.avatarUrl;
  if (config.actionUrl) {
    body.components = [
      {
        type: 1,
        components: [
          { type: 2, style: 5, label: (config.actionLabel || "查看详情").slice(0, 80), url: config.actionUrl },
        ],
      },
    ];
  }
  return body;
}

export async function sendDiscord(
  config: DiscordConfig,
  ready: boolean,
  payload: NotifyPayload,
): Promise<ChannelResult> {
  if (!ready) return mockResult();
  try {
    const url = new URL(config.webhookUrl || "");
    url.searchParams.set("wait", "true");
    const body =
      payload.rendered?.format === "json" ? jsonRecord(payload.rendered.content) : buildDiscordMessage(payload, config);
    if (!Object.keys(body).length) throw new Error("Discord 模板必须生成非空 JSON 对象");
    if (config.username) body.username = config.username;
    if (config.avatarUrl) body.avatar_url = config.avatarUrl;
    if (config.actionUrl && !body.components) body.components = buildDiscordMessage(payload, config).components;
    const response = await requestWithRetry(
      url.toString(),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    return { status: "sent", messageId: typeof data.id === "string" ? data.id : "discord-message" };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}
