import { afterEach, describe, expect, it, vi } from "vitest";
import { sendDingTalk, signedDingTalkUrl, validateConfig } from "../../src/channels/dingtalk";
import { hmacSha256Base64 } from "../../src/channels/sign";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody } from "../helpers/http";

const config = {
  webhookUrl: "https://oapi.dingtalk.com/robot/send?access_token=token",
  secret: "secret",
  mentionAll: "true",
  maxAttempts: "1",
};

afterEach(() => vi.unstubAllGlobals());

describe("DingTalk channel", () => {
  it("validates webhook and signs timestamped URLs", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig(config).ok).toBe(true);
    const url = new URL(await signedDingTalkUrl(config, "1710000000000"));
    expect(url.searchParams.get("timestamp")).toBe("1710000000000");
    expect(url.searchParams.get("sign")).toBe(await hmacSha256Base64("secret", "1710000000000\nsecret"));
  });

  it("sends markdown and @all", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ errcode: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendDingTalk(config, true, notifyFixture())).status).toBe("sent");
    const body = requestBody(fetchMock.mock.calls[0]?.[1] as RequestInit);
    expect(body.at).toEqual({ isAtAll: true });
    expect(body.msgtype).toBe("markdown");
  });

  it("returns provider and HTTP failures", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ errcode: 310000, errmsg: "invalid sign" }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendDingTalk(config, true, notifyFixture())).error).toBe("invalid sign");
    fetchMock.mockResolvedValueOnce(jsonResponse({ message: "bad" }, 400));
    expect((await sendDingTalk(config, true, notifyFixture())).status).toBe("failed");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await sendDingTalk({}, false, notifyFixture())).mock).toBe(true);
  });
});
