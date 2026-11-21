import type { ExtendedChannel } from "./names";

export interface SettingField {
  key: string;
  label: string;
  kind: "text" | "password" | "textarea" | "select";
  secret?: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: Array<{ value: string; label: string }>;
}

const retryFields: SettingField[] = [
  { key: "maxAttempts", label: "最大尝试次数", kind: "text", defaultValue: "3", placeholder: "1-6" },
  { key: "baseMs", label: "退避基数（毫秒）", kind: "text", defaultValue: "200", placeholder: "200" },
];

const mentionField: SettingField = {
  key: "mentionAll",
  label: "@ 所有人",
  kind: "select",
  defaultValue: "",
  options: [
    { value: "", label: "关闭" },
    { value: "true", label: "开启" },
  ],
};

export const CHANNEL_SETTING_FIELDS: Record<ExtendedChannel, SettingField[]> = {
  slack: [
    {
      key: "webhookUrl",
      label: "Incoming Webhook",
      kind: "password",
      secret: true,
      placeholder: "https://hooks.slack.com/services/...",
    },
    { key: "botToken", label: "Bot Token（优先于 Webhook）", kind: "password", secret: true, placeholder: "xoxb-..." },
    { key: "channel", label: "Bot Channel", kind: "text", placeholder: "#notifications" },
    { key: "threadTs", label: "线程 Thread TS（可选）", kind: "text", placeholder: "1710000000.000100" },
    ...retryFields,
  ],
  discord: [
    {
      key: "webhookUrl",
      label: "Webhook URL",
      kind: "password",
      secret: true,
      placeholder: "https://discord.com/api/webhooks/...",
    },
    { key: "username", label: "显示名称", kind: "text", defaultValue: "Notify Gateway" },
    { key: "avatarUrl", label: "头像 URL", kind: "text" },
    { key: "actionUrl", label: "链接按钮 URL", kind: "text" },
    { key: "actionLabel", label: "链接按钮文字", kind: "text", defaultValue: "查看详情" },
    ...retryFields,
  ],
  webhook: [
    { key: "url", label: "HTTP URL", kind: "password", secret: true, placeholder: "https://example.com/hooks/notify" },
    {
      key: "method",
      label: "方法",
      kind: "select",
      defaultValue: "POST",
      options: [
        { value: "POST", label: "POST" },
        { value: "PUT", label: "PUT" },
        { value: "PATCH", label: "PATCH" },
      ],
    },
    { key: "headers", label: "自定义 Header（JSON）", kind: "textarea", placeholder: '{"X-Source":"notify-gateway"}' },
    { key: "bodyTemplate", label: "Body 模板", kind: "textarea", placeholder: '{"title":"{{title}}","data":{{data}}}' },
    { key: "hmacSecret", label: "HMAC-SHA256 密钥", kind: "password", secret: true },
    { key: "hmacHeader", label: "签名 Header", kind: "text", defaultValue: "X-Notify-Signature-256" },
    ...retryFields,
  ],
  pushdeer: [
    { key: "server", label: "Server", kind: "text", defaultValue: "https://api2.pushdeer.com" },
    { key: "pushKeys", label: "Push Key（逗号或换行分隔）", kind: "textarea", secret: true },
    ...retryFields,
  ],
  serverchan: [
    { key: "sendKey", label: "SendKey", kind: "password", secret: true, placeholder: "sct..." },
    { key: "tags", label: "标签", kind: "text", placeholder: "backup|production" },
    ...retryFields,
  ],
  bark: [
    { key: "server", label: "Server", kind: "text", defaultValue: "https://api.day.app" },
    { key: "deviceKeys", label: "Device Key（逗号或换行分隔）", kind: "textarea", secret: true },
    { key: "sound", label: "音效", kind: "text", defaultValue: "default" },
    { key: "group", label: "分组", kind: "text" },
    { key: "icon", label: "图标 URL", kind: "text" },
    {
      key: "level",
      label: "推送级别",
      kind: "select",
      defaultValue: "active",
      options: [
        { value: "active", label: "active" },
        { value: "timeSensitive", label: "timeSensitive" },
        { value: "passive", label: "passive" },
        { value: "critical", label: "critical" },
      ],
    },
    { key: "url", label: "跳转 URL", kind: "text" },
    ...retryFields,
  ],
  feishu: [
    { key: "webhookUrl", label: "GroupBot Webhook", kind: "password", secret: true },
    { key: "secret", label: "签名校验 Secret", kind: "password", secret: true },
    mentionField,
    ...retryFields,
  ],
  dingtalk: [
    { key: "webhookUrl", label: "GroupBot Webhook", kind: "password", secret: true },
    { key: "secret", label: "加签 Secret", kind: "password", secret: true },
    mentionField,
    ...retryFields,
  ],
  wework: [
    { key: "webhookUrl", label: "GroupBot Webhook", kind: "password", secret: true },
    mentionField,
    ...retryFields,
  ],
  matrix: [
    { key: "homeserver", label: "Homeserver", kind: "text", placeholder: "https://matrix.example.org" },
    { key: "accessToken", label: "Access Token", kind: "password", secret: true },
    { key: "roomId", label: "Room ID", kind: "text", placeholder: "!room:matrix.org" },
    {
      key: "encryption",
      label: "端到端加密",
      kind: "select",
      defaultValue: "",
      options: [
        { value: "", label: "普通房间" },
        { value: "megolm", label: "Megolm（需要设备会话，当前不支持）" },
      ],
    },
    ...retryFields,
  ],
};

export function integrationEnvKey(channel: ExtendedChannel, key: string): string {
  const snake = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
  return `${channel.toUpperCase()}_${snake}`;
}
