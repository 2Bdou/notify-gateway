import { afterEach, describe, expect, it, vi } from "vitest";
import { pushDeerKeys, sendPushDeer, validateConfig } from "../../src/channels/pushdeer";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, textResponse } from "../helpers/http";

const config = { pushKeys: "key-1,key-2", maxAttempts: "1", baseMs: "1" };

afterEach(() => vi.unstubAllGlobals());

describe("PushDeer channel", () => {
  it("validates keys and supports multiple devices", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(pushDeerKeys({ pushKeys: "a, a\nb" })).toEqual(["a", "b"]);
    expect((await sendPushDeer({}, false, notifyFixture())).mock).toBe(true);
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ code: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendPushDeer(config, true, notifyFixture());
    expect(result.status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[1]?.body)).toContain("type=markdown");
  });

  it("keeps partial device successes and reports total failure", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(textResponse("bad", 400))
      .mockResolvedValueOnce(jsonResponse({ code: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const partial = await sendPushDeer(config, true, notifyFixture());
    expect(partial.status).toBe("sent");
    expect(partial.error).toContain("HTTP 400");

    fetchMock.mockRejectedValue(new Error("offline"));
    const failed = await sendPushDeer(config, true, notifyFixture());
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("offline");
  });
});
