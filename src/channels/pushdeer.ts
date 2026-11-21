import type { ChannelResult, NotifyPayload } from "../types";
import { groupMarkdown } from "./group-bot";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface PushDeerConfig extends IntegrationFields {
  server?: string;
  pushKeys?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_pushdeer_${crypto.randomUUID()}`, mock: true };
}

export function pushDeerKeys(config: IntegrationFields): string[] {
  return [
    ...new Set(
      (config.pushKeys || "")
        .split(/[\s,]+/)
        .map((key) => key.trim())
        .filter(Boolean),
    ),
  ];
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  if (!pushDeerKeys(config).length) errors.push("PushDeer Push Key 至少填写一个");
  const invalid = validateHttpUrl(config.server || "https://api2.pushdeer.com", true);
  if (invalid) errors.push(`PushDeer Server ${invalid}`);
  return { ok: errors.length === 0, errors };
}

export async function sendPushDeer(
  config: PushDeerConfig,
  ready: boolean,
  payload: NotifyPayload,
): Promise<ChannelResult> {
  if (!ready) return mockResult();
  const base = (config.server || "https://api2.pushdeer.com").replace(/\/$/, "");
  const attempts = pushDeerKeys(config).map(async (pushkey) => {
    const body = new URLSearchParams({
      pushkey,
      text: payload.title,
      desp: groupMarkdown(payload),
      type: "markdown",
    });
    const response = await requestWithRetry(
      `${base}/message/push`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: body.toString(),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    if (typeof data.code === "number" && data.code !== 0) throw new Error(`PushDeer code ${data.code}`);
    return response.headers.get("x-request-id") || `pushdeer-${response.status}`;
  });
  const results = await Promise.allSettled(attempts);
  const ids = results.filter((result) => result.status === "fulfilled").map((result) => result.value);
  const errors = results.filter((result) => result.status === "rejected").map((result) => errorMessage(result.reason));
  if (!ids.length) return { status: "failed", error: errors.join("; ") || "PushDeer 发送失败" };
  return { status: "sent", messageId: ids.join(","), ...(errors.length ? { error: errors.join("; ") } : {}) };
}
