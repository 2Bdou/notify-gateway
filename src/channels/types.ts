import type { ChannelConfig } from "../settings";
import type { Channel, ChannelResult, NotifyPayload } from "../types";
import type { ExtendedChannel } from "./names";

export interface ConfigValidation {
  ok: boolean;
  errors: string[];
}

export type IntegrationFields = Record<string, string | undefined>;

export interface RegisteredChannel {
  label: string;
  send(config: ChannelConfig, payload: NotifyPayload): Promise<ChannelResult>;
  validateConfig(config: ChannelConfig): ConfigValidation;
  mockResult(): ChannelResult;
}

export interface IntegrationChannel {
  label: string;
  send(config: IntegrationFields, ready: boolean, payload: NotifyPayload): Promise<ChannelResult>;
  validateConfig(config: IntegrationFields): ConfigValidation;
  mockResult(): ChannelResult;
}

export type ChannelRegistry = Record<Channel, RegisteredChannel>;
export type IntegrationRegistry = Record<ExtendedChannel, IntegrationChannel>;
