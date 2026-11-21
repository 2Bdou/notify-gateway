import type { ChannelConfig } from "../settings";
import type { ChannelResult, NotifyPayload } from "../types";
import { mockResult as mockEmailResult, sendEmail, validateConfig as validateEmailConfig } from "./email";
import { CHANNELS, CHANNEL_LABELS, isChannel } from "./names";
import { mockResult as mockTelegramResult, sendTelegram, validateConfig as validateTelegramConfig } from "./telegram";
import type { ChannelRegistry, ConfigValidation } from "./types";
import type { Channel } from "./names";

export { CHANNELS, CHANNEL_LABELS, isChannel };

export const channelRegistry: ChannelRegistry = {
  email: {
    label: CHANNEL_LABELS.email,
    send: (config, payload) => sendEmail(config.smtp, config.smtpReady, payload),
    validateConfig: (config) => validateEmailConfig(config.smtp),
    mockResult: mockEmailResult,
  },
  telegram: {
    label: CHANNEL_LABELS.telegram,
    send: (config, payload) => sendTelegram(config.telegram, config.telegramReady, payload),
    validateConfig: (config) => validateTelegramConfig(config.telegram),
    mockResult: mockTelegramResult,
  },
};

export function sendChannel(channel: Channel, config: ChannelConfig, payload: NotifyPayload): Promise<ChannelResult> {
  return channelRegistry[channel].send(config, payload);
}

export function validateChannelConfig(channel: Channel, config: ChannelConfig): ConfigValidation {
  return channelRegistry[channel].validateConfig(config);
}
