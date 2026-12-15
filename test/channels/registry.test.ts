import { describe, expect, it } from "vitest";
import { CHANNELS, channelRegistry, isChannel, sendChannel, validateChannelConfig } from "../../src/channels/registry";
import { emptyStored, resolveChannelConfig } from "../../src/settings";
import type { Env } from "../../src/types";
import { notifyFixture } from "../fixtures/notify";

const payload = notifyFixture();

function config() {
  return resolveChannelConfig(emptyStored(), {} as Env);
}

describe("channel registry", () => {
  it("registers every supported channel exactly once", () => {
    expect(new Set(CHANNELS).size).toBe(CHANNELS.length);
    expect(Object.keys(channelRegistry).sort()).toEqual([...CHANNELS].sort());
  });

  it("narrows unknown channel names", () => {
    expect(isChannel("email")).toBe(true);
    expect(isChannel("telegram")).toBe(true);
    expect(isChannel("unknown")).toBe(false);
    expect(isChannel(null)).toBe(false);
  });

  it.each(CHANNELS)("returns a mock result for unconfigured %s", async (channel) => {
    const result = await sendChannel(channel, config(), payload);
    expect(result.status).toBe("sent");
    expect(result.mock).toBe(true);
    expect(result.messageId).toContain("mock_");
    expect(channelRegistry[channel].mockResult().mock).toBe(true);
  });

  it.each(CHANNELS)("validates missing %s configuration", (channel) => {
    const result = validateChannelConfig(channel, config());
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
