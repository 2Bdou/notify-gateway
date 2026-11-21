import { afterEach, describe, expect, it, vi } from "vitest";
import { barkKeys, sendBark, validateConfig } from "../../src/channels/bark";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, requestBody } from "../helpers/http";

const config = { deviceKeys: "device-1,device-2", sound: "alarm", group: "ops", maxAttempts: "1" };

afterEach(() => vi.unstubAllGlobals());

describe("Bark channel", () => {
  it("validates devices, levels and URLs", async () => {
    expect(validateConfig({}).ok).toBe(false);
    expect(validateConfig({ ...config, level: "invalid" }).ok).toBe(false);
    expect(validateConfig({ ...config, level: "critical" }).ok).toBe(true);
    expect(barkKeys({ deviceKeys: "a,a b" })).toEqual(["a", "b"]);
    expect((await sendBark({}, false, notifyFixture())).mock).toBe(true);
  });

  it("sends custom sounds and groups to every device", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ code: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendBark(config, true, notifyFixture());
    expect(result.status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = requestBody(fetchMock.mock.calls[0]?.[1] as RequestInit);
    expect(body).toMatchObject({ sound: "alarm", group: "ops", device_key: "device-1" });
  });

  it("preserves partial success and reports total failure", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(jsonResponse({ code: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const partial = await sendBark(config, true, notifyFixture());
    expect(partial.status).toBe("sent");
    expect(partial.error).toContain("offline");

    fetchMock.mockRejectedValue(new Error("down"));
    expect((await sendBark(config, true, notifyFixture())).status).toBe("failed");
  });
});
