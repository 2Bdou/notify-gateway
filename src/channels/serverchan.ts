import type { ChannelResult, NotifyPayload } from "../types";
import { groupMarkdown } from "./group-bot";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry } from "./http";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface ServerChanConfig extends IntegrationFields {
  sendKey?: string;
  tags?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_serverchan_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  if (!config.sendKey) errors.push("Server酱 SendKey 必填");
  if (config.sendKey && !/^sct\d+[A-Za-z0-9_-]+$/i.test(config.sendKey)) errors.push("Server酱 SendKey 格式不正确");
  return { ok: errors.length === 0, errors };
}

export async function sendServerChan(
  config: ServerChanConfig,
  ready: boolean,
  payload: NotifyPayload,
): Promise<ChannelResult> {
  if (!ready) return mockResult();
  try {
    const response = await requestWithRetry(
      `https://sctapi.ftqq.com/${encodeURIComponent(config.sendKey || "")}.send`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({
          title: payload.title.slice(0, 32),
          desp: groupMarkdown(payload),
          tags: config.tags || payload.level,
        }),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    if (typeof data.code === "number" && data.code !== 0) {
      throw new Error(typeof data.message === "string" ? data.message : `Server酱 code ${data.code}`);
    }
    const nested =
      data.data && typeof data.data === "object" && !Array.isArray(data.data)
        ? (data.data as Record<string, unknown>)
        : {};
    return {
      status: "sent",
      messageId: typeof nested.pushid === "string" ? nested.pushid : `serverchan-${response.status}`,
    };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}
