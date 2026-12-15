export const CHANNELS = [
  "email",
  "telegram",
  "slack",
  "discord",
  "webhook",
  "pushdeer",
  "serverchan",
  "bark",
  "feishu",
  "dingtalk",
  "wework",
  "matrix",
] as const;

export type Channel = (typeof CHANNELS)[number];

export const EXTENDED_CHANNELS = [
  "slack",
  "discord",
  "webhook",
  "pushdeer",
  "serverchan",
  "bark",
  "feishu",
  "dingtalk",
  "wework",
  "matrix",
] as const;

export type ExtendedChannel = (typeof EXTENDED_CHANNELS)[number];

export const CHANNEL_LABELS: Record<Channel, string> = {
  email: "邮件",
  telegram: "Telegram",
  slack: "Slack",
  discord: "Discord",
  webhook: "Webhook",
  pushdeer: "PushDeer",
  serverchan: "Server酱",
  bark: "Bark",
  feishu: "飞书",
  dingtalk: "钉钉",
  wework: "企业微信",
  matrix: "Matrix",
};

export function isChannel(value: unknown): value is Channel {
  return typeof value === "string" && (CHANNELS as readonly string[]).includes(value);
}

export function isExtendedChannel(value: unknown): value is ExtendedChannel {
  return typeof value === "string" && (EXTENDED_CHANNELS as readonly string[]).includes(value);
}
