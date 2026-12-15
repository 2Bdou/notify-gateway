import { describe, expect, it } from "vitest";
import { verifyWebhookSignature } from "../../src/webhooks/signatures";
import { transformGitLab } from "../../src/webhooks/transformers/gitlab";
import { gitlabPush } from "../fixtures/webhooks";

describe("GitLab transformer", () => {
  it("transforms a push fixture", () => {
    const result = transformGitLab({ payload: gitlabPush, headers: new Headers({ "X-Gitlab-Event": "Push Hook" }) });
    expect(result.title).toContain("example/notify");
    expect(result.content).toContain("gitlab-user");
  });

  it("rejects missing project fields", () => {
    expect(() => transformGitLab({ payload: { object_kind: "push" }, headers: new Headers() })).toThrow();
  });

  it("validates the shared secret token", async () => {
    expect(await verifyWebhookSignature("gitlab", "secret", new Headers({ "X-Gitlab-Token": "secret" }), "{}")).toBe(
      true,
    );
    expect(await verifyWebhookSignature("gitlab", "secret", new Headers({ "X-Gitlab-Token": "wrong" }), "{}")).toBe(
      false,
    );
  });
});
