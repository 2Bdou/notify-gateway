import type { ChannelResult, NotifyPayload } from "../types";
import { configAttempts, configBaseMs, errorMessage, requestWithRetry, validateHttpUrl } from "./http";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface BarkConfig extends IntegrationFields {
  server?: string;
  deviceKeys?: string;
  sound?: string;
  group?: string;
  icon?: string;
  level?: string;
  url?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_bark_${crypto.randomUUID()}`, mock: true };
}

export function barkKeys(config: IntegrationFields): string[] {
  return [
    ...new Set(
      (config.deviceKeys || "")
        .split(/[\s,]+/)
        .map((key) => key.trim())
        .filter(Boolean),
    ),
  ];
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  if (!barkKeys(config).length) errors.push("Bark Device Key 至少填写一个");
  const invalid = validateHttpUrl(config.server || "https://api.day.app", true);
  if (invalid) errors.push(`Bark Server ${invalid}`);
  if (config.level && !["active", "timeSensitive", "passive", "critical"].includes(config.level)) {
    errors.push("Bark 推送级别不正确");
  }
  if (config.url) {
    const urlError = validateHttpUrl(config.url, true);
    if (urlError) errors.push(`Bark 跳转 ${urlError}`);
  }
  return { ok: errors.length === 0, errors };
}

export async function sendBark(config: BarkConfig, ready: boolean, payload: NotifyPayload): Promise<ChannelResult> {
  if (!ready) return mockResult();
  const base = (config.server || "https://api.day.app").replace(/\/$/, "");
  const attempts = barkKeys(config).map(async (deviceKey) => {
    const response = await requestWithRetry(
      `${base}/push`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          device_key: deviceKey,
          title: payload.title,
          body: `${payload.content}\n${payload.data.success}/${payload.data.total} 成功，${payload.data.failed} 失败`,
          sound: config.sound || "default",
          group: config.group || payload.source,
          ...(config.icon ? { icon: config.icon } : {}),
          ...(config.level ? { level: config.level } : {}),
          ...(config.url ? { url: config.url } : {}),
        }),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    return response.headers.get("x-request-id") || `bark-${response.status}`;
  });
  const results = await Promise.allSettled(attempts);
  const ids = results.filter((result) => result.status === "fulfilled").map((result) => result.value);
  const errors = results.filter((result) => result.status === "rejected").map((result) => errorMessage(result.reason));
  if (!ids.length) return { status: "failed", error: errors.join("; ") || "Bark 发送失败" };
  return { status: "sent", messageId: ids.join(","), ...(errors.length ? { error: errors.join("; ") } : {}) };
}
