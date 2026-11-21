import { afterEach, describe, expect, it, vi } from "vitest";
import { buildFeishuMessage, sendFeishu, validateConfig } from "../../src/channels/feishu";
import { hmacSha256Base64 } from "../../src/channels/sign";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody, textResponse } from "../helpers/http";

const config = {
  webhookUrl: "https://open.feishu.cn/open-apis/bot/v2/hook/token",
  secret: "secret",
  mentionAll: "true",
  maxAttempts: "2",
  baseMs: "1",
};

afterEach(() => vi.unstubAllGlobals());

describe("Feishu channel", () => {
  it("validates webhook and creates signed cards", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig(config).ok).toBe(true);
    const body = await buildFeishuMessage(notifyFixture(), config, "1710000000");
    expect(body.timestamp).toBe("1710000000");
    expect(body.sign).toBe(await hmacSha256Base64("1710000000\nsecret", ""));
    expect(JSON.stringify(body.card)).toContain("<at user_id=");
    expect((await sendFeishu({}, false, notifyFixture())).mock).toBe(true);
  });

  it("sends interactive cards and handles provider errors", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ code: 0, message_id: "msg-1" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendFeishu(config, true, notifyFixture())).toEqual({ status: "sent", messageId: "msg-1" });
    expect(requestBody(fetchMock.mock.calls[0]?.[1] as RequestInit).msg_type).toBe("interactive");

    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 19001, msg: "invalid sign" }));
    expect((await sendFeishu(config, true, notifyFixture())).error).toBe("invalid sign");
  });

  it("retries rate limited requests", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(textResponse("limited", 429, { "Retry-After": "0" }))
      .mockResolvedValueOnce(jsonResponse({ code: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendFeishu(config, true, notifyFixture())).status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
