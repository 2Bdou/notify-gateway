import { afterEach, describe, expect, it, vi } from "vitest";
import { buildSlackMessage, mockResult, sendSlack, validateConfig } from "../../src/channels/slack";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody, textResponse } from "../helpers/http";

afterEach(() => vi.unstubAllGlobals());

describe("slack channel", () => {
  it("validates configuration and returns mock results", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig({ botToken: "xoxb-test" }).errors).toContain("Slack Channel 必填");
    expect(validateConfig({ webhookUrl: "https://example.com/hook" }).ok).toBe(false);
    expect(mockResult().mock).toBe(true);
    expect((await sendSlack({}, false, notifyFixture())).mock).toBe(true);
  });

  it("sends blocks, attachments and thread replies with a bot token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, ts: "171.001" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendSlack(
      { botToken: "xoxb-test", channel: "#alerts", threadTs: "171.000" },
      true,
      notifyFixture(),
    );
    expect(result).toEqual({ status: "sent", messageId: "171.001" });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).toMatchObject({ Authorization: "Bearer xoxb-test" });
    const body = requestBody(init);
    expect(body.channel).toBe("#alerts");
    expect(body.thread_ts).toBe("171.000");
    expect(body.blocks).toBeDefined();
    expect(body.attachments).toBeDefined();
    expect(buildSlackMessage(notifyFixture()).text).toContain("备份完成");
  });

  it("retries rate limits and reports API failures", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(textResponse("limited", 429, { "Retry-After": "0" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, ts: "171.002" }));
    vi.stubGlobal("fetch", fetchMock);
    const config = { webhookUrl: "https://hooks.slack.com/services/T/B/key", maxAttempts: "2", baseMs: "1" };
    expect((await sendSlack(config, true, notifyFixture())).status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: false, error: "invalid_auth" }));
    const failed = await sendSlack({ ...config, botToken: "bad", channel: "#alerts" }, true, notifyFixture());
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("invalid_auth");
  });

  it("does not retry permanent HTTP errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: "bad" }, 400));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendSlack(
      { webhookUrl: "https://hooks.slack.com/services/T/B/key", maxAttempts: "4" },
      true,
      notifyFixture(),
    );
    expect(result.status).toBe("failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
