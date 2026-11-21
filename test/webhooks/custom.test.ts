import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "../../src/crypto";
import { verifyWebhookSignature } from "../../src/webhooks/signatures";
import { transformCustom } from "../../src/webhooks/transformers/custom";
import { customMessage } from "../fixtures/webhooks";

describe("custom transformer", () => {
  it("transforms a custom message fixture", () => {
    const result = transformCustom({ payload: customMessage, headers: new Headers() });
    expect(result).toMatchObject({ source: "custom-ci", title: "部署完成", level: "success" });
  });

  it("rejects missing fields and invalid levels", () => {
    expect(() => transformCustom({ payload: {}, headers: new Headers() })).toThrow();
    expect(() => transformCustom({ payload: { ...customMessage, level: "invalid" }, headers: new Headers() })).toThrow(
      "level 值无效",
    );
  });

  it("accepts valid signatures and rejects invalid signatures", async () => {
    const raw = JSON.stringify(customMessage);
    const signature = await hmacSha256Hex("secret", raw);
    expect(
      await verifyWebhookSignature(
        "custom",
        "secret",
        new Headers({ "X-Notify-Signature-256": `sha256=${signature}` }),
        raw,
      ),
    ).toBe(true);
    expect(
      await verifyWebhookSignature("custom", "secret", new Headers({ "X-Notify-Signature-256": "sha256=bad" }), raw),
    ).toBe(false);
  });
});
