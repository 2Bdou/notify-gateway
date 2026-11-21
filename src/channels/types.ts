import type { ChannelConfig } from "../settings";
import type { Channel, ChannelResult, NotifyPayload } from "../types";

export interface ConfigValidation {
  ok: boolean;
  errors: string[];
}

export interface RegisteredChannel {
  label: string;
  send(config: ChannelConfig, payload: NotifyPayload): Promise<ChannelResult>;
  validateConfig(config: ChannelConfig): ConfigValidation;
  mockResult(): ChannelResult;
}

export type ChannelRegistry = Record<Channel, RegisteredChannel>;
