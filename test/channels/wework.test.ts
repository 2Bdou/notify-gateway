import { afterEach, describe, expect, it, vi } from "vitest";
import { sendWeWork, validateConfig } from "../../src/channels/wework";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody, textResponse } from "../helpers/http";

const config = {
  webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=key",
  mentionAll: "true",
  maxAttempts: "2",
  baseMs: "1",
};

afterEach(() => vi.unstubAllGlobals());

describe("WeWork channel", () => {
  it("validates configuration and sends markdown with @all", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig(config).ok).toBe(true);
    expect((await sendWeWork({}, false, notifyFixture())).mock).toBe(true);
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ errcode: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendWeWork(config, true, notifyFixture())).status).toBe("sent");
    const body = requestBody(fetchMock.mock.calls[0]?.[1] as RequestInit);
    expect(body.msgtype).toBe("markdown");
    expect(JSON.stringify(body.markdown)).toContain("<@all>");
  });

  it("handles provider failures and retries rate limits", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ errcode: 93000, errmsg: "invalid webhook" }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendWeWork(config, true, notifyFixture())).error).toBe("invalid webhook");

    fetchMock
      .mockResolvedValueOnce(textResponse("limited", 429, { "Retry-After": "0" }))
      .mockResolvedValueOnce(jsonResponse({ errcode: 0 }));
    expect((await sendWeWork(config, true, notifyFixture())).status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
