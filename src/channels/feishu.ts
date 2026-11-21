import type { ChannelResult, NotifyPayload } from "../types";
import { groupMarkdown } from "./group-bot";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import { hmacSha256Base64 } from "./sign";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface FeishuConfig extends IntegrationFields {
  webhookUrl?: string;
  secret?: string;
  mentionAll?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_feishu_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  const invalid = validateHttpUrl(config.webhookUrl);
  if (invalid) errors.push(`飞书 Webhook ${invalid}`);
  if (config.webhookUrl && !invalid) {
    const host = new URL(config.webhookUrl).hostname;
    if (!["open.feishu.cn", "open.larksuite.com"].includes(host)) errors.push("飞书 Webhook 主机不正确");
  }
  return { ok: errors.length === 0, errors };
}

export async function buildFeishuMessage(
  payload: NotifyPayload,
  config: FeishuConfig,
  timestamp = Math.floor(Date.now() / 1000).toString(),
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = {
    timestamp,
    msg_type: "interactive",
    card: {
      config: { wide_screen_mode: true },
      header: {
        template: payload.level === "success" ? "green" : payload.level === "partial" ? "orange" : "red",
        title: { tag: "plain_text", content: payload.title },
      },
      elements: [
        {
          tag: "div",
          text: {
            tag: "lark_md",
            content: groupMarkdown(payload, config.mentionAll === "true", '<at user_id="all">所有人</at>'),
          },
        },
      ],
    },
  };
  if (config.secret) body.sign = await hmacSha256Base64(`${timestamp}\n${config.secret}`, "");
  return body;
}

export async function sendFeishu(config: FeishuConfig, ready: boolean, payload: NotifyPayload): Promise<ChannelResult> {
  if (!ready) return mockResult();
  try {
    const response = await requestWithRetry(
      config.webhookUrl || "",
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(await buildFeishuMessage(payload, config)),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    if (typeof data.code === "number" && data.code !== 0) {
      throw new Error(typeof data.msg === "string" ? data.msg : `飞书 code ${data.code}`);
    }
    return {
      status: "sent",
      messageId: typeof data.message_id === "string" ? data.message_id : `feishu-${response.status}`,
    };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}
