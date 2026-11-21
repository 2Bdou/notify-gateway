import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "../../src/crypto";
import { verifyWebhookSignature } from "../../src/webhooks/signatures";
import { transformGitHub } from "../../src/webhooks/transformers/github";
import { githubPush } from "../fixtures/webhooks";

describe("GitHub transformer", () => {
  it("transforms a push fixture", () => {
    const result = transformGitHub({ payload: githubPush, headers: new Headers({ "X-GitHub-Event": "push" }) });
    expect(result.title).toContain("example/notify");
    expect(result.content).toContain("1 个提交");
    expect(result.level).toBe("success");
  });

  it("rejects missing repository fields", () => {
    expect(() => transformGitHub({ payload: {}, headers: new Headers({ "X-GitHub-Event": "push" }) })).toThrow();
  });

  it("accepts valid signatures and rejects invalid signatures", async () => {
    const raw = JSON.stringify(githubPush);
    const signature = await hmacSha256Hex("secret", raw);
    expect(
      await verifyWebhookSignature(
        "github",
        "secret",
        new Headers({ "X-Hub-Signature-256": `sha256=${signature}` }),
        raw,
      ),
    ).toBe(true);
    expect(
      await verifyWebhookSignature("github", "secret", new Headers({ "X-Hub-Signature-256": "sha256=bad" }), raw),
    ).toBe(false);
  });
});
