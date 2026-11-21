import { afterEach, describe, expect, it, vi } from "vitest";
import { hmacSha256Hex } from "../../src/crypto";
import {
  buildWebhookRequest,
  parseWebhookHeaders,
  renderWebhookBody,
  sendWebhook,
  validateConfig,
} from "../../src/channels/webhook";
import { notifyFixture } from "../fixtures/notify";
import { jsonResponse, textResponse } from "../helpers/http";

afterEach(() => vi.unstubAllGlobals());

describe("generic webhook channel", () => {
  it("validates SSRF, methods and headers", () => {
    expect(validateConfig({ url: "http://127.0.0.1/hook" }).ok).toBe(false);
    expect(validateConfig({ url: "https://example.com/hook", method: "DELETE" }).ok).toBe(false);
    expect(validateConfig({ url: "https://example.com/hook", headers: "[]" }).ok).toBe(false);
    expect(parseWebhookHeaders('{"X-Test":1}').headers["X-Test"]).toBe("1");
    expect(parseWebhookHeaders('{"Host":"evil"}').error).toBeTruthy();
  });

  it("renders JSON safely and signs the exact raw body", async () => {
    const payload = notifyFixture({ title: '标题"quoted"' });
    const body = renderWebhookBody('{"title":"{{title}}","data":{{data}}}', payload);
    expect(JSON.parse(body)).toMatchObject({ title: '标题"quoted"' });
    const request = await buildWebhookRequest(
      { url: "https://example.com/hook", bodyTemplate: body, hmacSecret: "secret" },
      payload,
    );
    const headers = request.init.headers as Record<string, string>;
    expect(headers["X-Notify-Signature-256"]).toBe(`sha256=${await hmacSha256Hex("secret", body)}`);
  });

  it("sends custom headers and returns request ids", async () => {
    const fetchMock = vi.fn().mockResolvedValue(textResponse('{"id":"hook-1"}', 200, { "X-Request-Id": "req-1" }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendWebhook(
      { url: "https://example.com/hook", headers: '{"X-Source":"test"}', hmacSecret: "secret" },
      true,
      notifyFixture(),
    );
    expect(result).toEqual({ status: "sent", messageId: "req-1" });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).toMatchObject({ "X-Source": "test" });
  });

  it("retries 429 but not permanent failures", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(textResponse("limited", 429, { "Retry-After": "0" }))
      .mockResolvedValueOnce(jsonResponse({ id: "hook-2" }));
    vi.stubGlobal("fetch", fetchMock);
    const config = { url: "https://example.com/hook", maxAttempts: "2", baseMs: "1" };
    expect((await sendWebhook(config, true, notifyFixture())).status).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValueOnce(textResponse("bad", 400));
    expect((await sendWebhook(config, true, notifyFixture())).status).toBe("failed");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
