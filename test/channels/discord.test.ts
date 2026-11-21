import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDiscordMessage, sendDiscord, validateConfig } from "../../src/channels/discord";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody, textResponse } from "../helpers/http";

const config = { webhookUrl: "https://discord.com/api/webhooks/123/token", maxAttempts: "2", baseMs: "1" };

afterEach(() => vi.unstubAllGlobals());

describe("discord channel", () => {
  it("validates webhook and action URLs", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig(config).ok).toBe(true);
    expect(validateConfig({ ...config, actionUrl: "http://127.0.0.1/admin" }).ok).toBe(false);
    expect((await sendDiscord({}, false, notifyFixture())).mock).toBe(true);
  });

  it("sends embeds and link buttons", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: "msg-1" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendDiscord({ ...config, actionUrl: "https://example.com/tasks/1" }, true, notifyFixture());
    expect(result).toEqual({ status: "sent", messageId: "msg-1" });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("wait=true");
    const body = requestBody(fetchMock.mock.calls[0]?.[1] as RequestInit);
    expect(body.embeds).toBeDefined();
    expect(body.components).toBeDefined();
    expect(buildDiscordMessage(notifyFixture()).username).toBe("Notify Gateway");
  });

  it("backs off on Discord rate limits", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(textResponse("rate limited", 429, { "X-RateLimit-Reset-After": "0" }))
      .mockResolvedValueOnce(jsonResponse({ id: "msg-2" }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendDiscord(config, true, notifyFixture())).status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns failures without retrying invalid requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ message: "invalid" }, 400));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendDiscord(config, true, notifyFixture());
    expect(result.status).toBe("failed");
    expect(result.error).toContain("HTTP 400");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
