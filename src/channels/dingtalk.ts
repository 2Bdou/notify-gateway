import type { ChannelResult, NotifyPayload } from "../types";
import { groupMarkdown } from "./group-bot";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import { hmacSha256Base64 } from "./sign";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface DingTalkConfig extends IntegrationFields {
  webhookUrl?: string;
  secret?: string;
  mentionAll?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_dingtalk_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  const invalid = validateHttpUrl(config.webhookUrl);
  if (invalid) errors.push(`钉钉 Webhook ${invalid}`);
  if (config.webhookUrl && !invalid && new URL(config.webhookUrl).hostname !== "oapi.dingtalk.com") {
    errors.push("钉钉 Webhook 主机不正确");
  }
  return { ok: errors.length === 0, errors };
}

export async function signedDingTalkUrl(config: DingTalkConfig, timestamp = Date.now().toString()): Promise<string> {
  const url = new URL(config.webhookUrl || "");
  if (config.secret) {
    const sign = await hmacSha256Base64(config.secret, `${timestamp}\n${config.secret}`);
    url.searchParams.set("timestamp", timestamp);
    url.searchParams.set("sign", sign);
  }
  return url.toString();
}

export async function sendDingTalk(
  config: DingTalkConfig,
  ready: boolean,
  payload: NotifyPayload,
): Promise<ChannelResult> {
  if (!ready) return mockResult();
  try {
    const response = await requestWithRetry(
      await signedDingTalkUrl(config),
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          msgtype: "markdown",
          markdown: { title: payload.title, text: groupMarkdown(payload, config.mentionAll === "true") },
          at: { isAtAll: config.mentionAll === "true" },
        }),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    if (typeof data.errcode === "number" && data.errcode !== 0) {
      throw new Error(typeof data.errmsg === "string" ? data.errmsg : `钉钉 errcode ${data.errcode}`);
    }
    return { status: "sent", messageId: `dingtalk-${response.status}` };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}
