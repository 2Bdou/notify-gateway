import type { ChannelResult, NotifyPayload } from "../types";
import { groupMarkdown } from "./group-bot";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface WeWorkConfig extends IntegrationFields {
  webhookUrl?: string;
  mentionAll?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_wework_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  const invalid = validateHttpUrl(config.webhookUrl);
  if (invalid) errors.push(`企业微信 Webhook ${invalid}`);
  if (config.webhookUrl && !invalid && new URL(config.webhookUrl).hostname !== "qyapi.weixin.qq.com") {
    errors.push("企业微信 Webhook 主机不正确");
  }
  return { ok: errors.length === 0, errors };
}

export async function sendWeWork(config: WeWorkConfig, ready: boolean, payload: NotifyPayload): Promise<ChannelResult> {
  if (!ready) return mockResult();
  try {
    const response = await requestWithRetry(
      config.webhookUrl || "",
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          msgtype: "markdown",
          markdown: { content: groupMarkdown(payload, config.mentionAll === "true").slice(0, 4096) },
        }),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    if (typeof data.errcode === "number" && data.errcode !== 0) {
      throw new Error(typeof data.errmsg === "string" ? data.errmsg : `企业微信 errcode ${data.errcode}`);
    }
    return { status: "sent", messageId: `wework-${response.status}` };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}
