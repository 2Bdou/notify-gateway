import { describe, expect, it, vi } from "vitest";
import {
  parseRetryAfter,
  privateHostname,
  requestWithRetry,
  retryDelayMs,
  validateHttpUrl,
} from "../../src/channels/http";
import { jsonResponse, textResponse } from "../helpers/http";

describe("channel HTTP helpers", () => {
  it("computes exponential backoff with jitter", () => {
    expect(retryDelayMs(2, 100, () => 0.5)).toBe(450);
    expect(parseRetryAfter(new Headers({ "Retry-After": "2" }))).toBe(2000);
    expect(parseRetryAfter(new Headers({ "X-RateLimit-Reset-After": "0.25" }))).toBe(250);
    expect(parseRetryAfter(new Headers({ "Retry-After": "invalid" }))).toBeUndefined();
  });

  it("blocks private and credential URLs", () => {
    expect(validateHttpUrl("https://localhost/hook")).toBeTruthy();
    expect(validateHttpUrl("https://192.168.1.2/hook")).toBeTruthy();
    expect(validateHttpUrl("https://user:pass@example.com/hook")).toBeTruthy();
    expect(validateHttpUrl("http://example.com/hook")).toBeTruthy();
    expect(validateHttpUrl("http://example.com/hook", true)).toBeNull();
    expect(privateHostname("fc.example.com")).toBe(false);
    expect(privateHostname("fd00::1")).toBe(true);
  });

  it("retries network errors with injectable sleep", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestWithRetry(
      "https://example.com",
      {},
      { maxAttempts: 2, baseMs: 10, random: () => 0, sleep },
    );
    expect(result.status).toBe(200);
    expect(sleep).toHaveBeenCalledWith(10);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("honors Retry-After and rejects redirects", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(textResponse("limited", 429, { "Retry-After": "3" }))
      .mockResolvedValueOnce(textResponse("ok"));
    vi.stubGlobal("fetch", fetchMock);
    await requestWithRetry("https://example.com", {}, { maxAttempts: 2, sleep });
    expect(sleep).toHaveBeenCalledWith(3000);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ redirect: "error" });
    vi.unstubAllGlobals();
  });
});
