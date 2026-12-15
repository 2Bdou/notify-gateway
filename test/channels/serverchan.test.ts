import { afterEach, describe, expect, it, vi } from "vitest";
import { sendServerChan, validateConfig } from "../../src/channels/serverchan";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody, textResponse } from "../helpers/http";

const config = { sendKey: "sct123abc", tags: "backup|prod", maxAttempts: "2", baseMs: "1" };

afterEach(() => vi.unstubAllGlobals());

describe("ServerChan channel", () => {
  it("validates SendKey and mock mode", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig({ sendKey: "bad" }).ok).toBe(false);
    expect(validateConfig(config).ok).toBe(true);
    expect((await sendServerChan({}, false, notifyFixture())).mock).toBe(true);
  });

  it("sends markdown cards with tags", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ code: 0, data: { pushid: "push-1" } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendServerChan(config, true, notifyFixture())).toEqual({ status: "sent", messageId: "push-1" });
    const body = requestBody(fetchMock.mock.calls[0]?.[1] as RequestInit);
    expect(body.tags).toBe("backup|prod");
    expect(String(body.desp)).toContain("备份完成");
  });

  it("handles API errors and retries rate limits", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ code: 40001, message: "bad key" }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendServerChan(config, true, notifyFixture())).error).toBe("bad key");

    fetchMock
      .mockResolvedValueOnce(textResponse("limited", 429, { "Retry-After": "0" }))
      .mockResolvedValueOnce(jsonResponse({ code: 0, data: { pushid: "push-2" } }));
    expect((await sendServerChan(config, true, notifyFixture())).status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
