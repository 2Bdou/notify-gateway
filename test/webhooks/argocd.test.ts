import { describe, expect, it } from "vitest";
import { verifyWebhookSignature } from "../../src/webhooks/signatures";
import { transformArgoCD } from "../../src/webhooks/transformers/argocd";
import { argoHealthy } from "../fixtures/webhooks";

describe("ArgoCD transformer", () => {
  it("transforms a healthy application fixture", () => {
    const result = transformArgoCD({ payload: argoHealthy, headers: new Headers() });
    expect(result.title).toContain("notify-prod");
    expect(result.content).toContain("Synced");
    expect(result.level).toBe("success");
  });

  it("maps degraded health and rejects missing fields", () => {
    const degraded = structuredClone(argoHealthy);
    degraded.app.status.health.status = "Degraded";
    expect(transformArgoCD({ payload: degraded, headers: new Headers() }).level).toBe("failed");
    expect(() => transformArgoCD({ payload: {}, headers: new Headers() })).toThrow();
  });

  it("validates the webhook token", async () => {
    expect(
      await verifyWebhookSignature("argocd", "secret", new Headers({ "X-Argo-Webhook-Token": "secret" }), "{}"),
    ).toBe(true);
    expect(
      await verifyWebhookSignature("argocd", "secret", new Headers({ "X-Argo-Webhook-Token": "wrong" }), "{}"),
    ).toBe(false);
  });
});
