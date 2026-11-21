import type { ChannelConfig } from "../settings";
import type { ChannelResult, NotifyPayload } from "../types";
import { mockResult as mockEmailResult, sendEmail, validateConfig as validateEmailConfig } from "./email";
import { integrationRegistry } from "./integrations";
import { CHANNELS, CHANNEL_LABELS, EXTENDED_CHANNELS, isChannel } from "./names";
import type { Channel, ExtendedChannel } from "./names";
import { mockResult as mockTelegramResult, sendTelegram, validateConfig as validateTelegramConfig } from "./telegram";
import type { ChannelRegistry, ConfigValidation, RegisteredChannel } from "./types";

export { CHANNELS, CHANNEL_LABELS, isChannel };

const extendedRegistry = Object.fromEntries(
  EXTENDED_CHANNELS.map((channel) => {
    const integration = integrationRegistry[channel];
    return [
      channel,
      {
        label: integration.label,
        send: (config: ChannelConfig, payload: NotifyPayload) =>
          integration.send(config.integrations[channel], config.integrationReady[channel], payload),
        validateConfig: (config: ChannelConfig) => integration.validateConfig(config.integrations[channel]),
        mockResult: integration.mockResult,
      },
    ];
  }),
) as Record<ExtendedChannel, RegisteredChannel>;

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
  ...extendedRegistry,
};

export function sendChannel(channel: Channel, config: ChannelConfig, payload: NotifyPayload): Promise<ChannelResult> {
  return channelRegistry[channel].send(config, payload);
}

export function validateChannelConfig(channel: Channel, config: ChannelConfig): ConfigValidation {
  return channelRegistry[channel].validateConfig(config);
}
