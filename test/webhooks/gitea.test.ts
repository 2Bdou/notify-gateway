import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "../../src/crypto";
import { verifyWebhookSignature } from "../../src/webhooks/signatures";
import { transformGitea } from "../../src/webhooks/transformers/gitea";
import { giteaPush } from "../fixtures/webhooks";

describe("Gitea transformer", () => {
  it("transforms a push fixture", () => {
    const result = transformGitea({ payload: giteaPush, headers: new Headers({ "X-Gitea-Event": "push" }) });
    expect(result.title).toContain("example/notify");
    expect(result.content).toContain("gitea-user");
  });

  it("rejects missing repository fields", () => {
    expect(() => transformGitea({ payload: {}, headers: new Headers({ "X-Gitea-Event": "push" }) })).toThrow();
  });

  it("accepts valid signatures and rejects invalid signatures", async () => {
    const raw = JSON.stringify(giteaPush);
    const signature = await hmacSha256Hex("secret", raw);
    expect(await verifyWebhookSignature("gitea", "secret", new Headers({ "X-Gitea-Signature": signature }), raw)).toBe(
      true,
    );
    expect(await verifyWebhookSignature("gitea", "secret", new Headers({ "X-Gitea-Signature": "bad" }), raw)).toBe(
      false,
    );
  });
});
