import type { ChannelResult, NotifyPayload } from "../types";
import { groupText } from "./group-bot";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface SlackConfig extends IntegrationFields {
  webhookUrl?: string;
  botToken?: string;
  channel?: string;
  threadTs?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_slack_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  const botMode = Boolean(config.botToken || config.channel);
  if (botMode) {
    if (!config.botToken) errors.push("Slack Bot Token 必填");
    if (!config.channel) errors.push("Slack Channel 必填");
  } else if (!config.webhookUrl) {
    errors.push("Slack Incoming Webhook 必填");
  }
  if (config.webhookUrl) {
    const invalid = validateHttpUrl(config.webhookUrl);
    if (invalid) errors.push(`Slack Webhook ${invalid}`);
    else if (new URL(config.webhookUrl).hostname !== "hooks.slack.com") errors.push("Slack Webhook 主机不正确");
  }
  return { ok: errors.length === 0, errors };
}

export function buildSlackMessage(payload: NotifyPayload): Record<string, unknown> {
  const color = payload.level === "success" ? "#36a64f" : payload.level === "partial" ? "#f2c744" : "#d72c41";
  return {
    text: `${payload.title}\n${payload.content}`,
    blocks: [
      { type: "header", text: { type: "plain_text", text: payload.title.slice(0, 150) } },
      { type: "section", text: { type: "mrkdwn", text: payload.content } },
      {
        type: "context",
        elements: [
          { type: "mrkdwn", text: `*${payload.source}* · ${payload.level} · ${groupText(payload).split("\n").at(-1)}` },
        ],
      },
    ],
    attachments: [
      {
        color,
        fields: [
          { title: "成功", value: String(payload.data.success), short: true },
          { title: "失败", value: String(payload.data.failed), short: true },
        ],
      },
    ],
  };
}

export async function sendSlack(config: SlackConfig, ready: boolean, payload: NotifyPayload): Promise<ChannelResult> {
  if (!ready) return mockResult();
  const botMode = Boolean(config.botToken);
  const url = botMode ? "https://slack.com/api/chat.postMessage" : config.webhookUrl || "";
  try {
    const body: Record<string, unknown> =
      payload.rendered?.format === "json" ? jsonRecord(payload.rendered.content) : buildSlackMessage(payload);
    if (!Object.keys(body).length) throw new Error("Slack 模板必须生成非空 JSON 对象");
    if (botMode) body.channel = config.channel;
    if (config.threadTs) body.thread_ts = config.threadTs;
    const response = await requestWithRetry(
      url,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          ...(botMode ? { Authorization: `Bearer ${config.botToken}` } : {}),
        },
        body: JSON.stringify(body),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    if (botMode && data.ok !== true)
      throw new Error(typeof data.error === "string" ? data.error : "Slack API rejected message");
    return {
      status: "sent",
      messageId: typeof data.ts === "string" ? data.ts : response.headers.get("x-slack-req-id") || "slack-webhook",
    };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}
