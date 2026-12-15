import { describe, expect, it } from "vitest";
import { hmacSha256Hex } from "../../src/crypto";
import { verifyWebhookSignature } from "../../src/webhooks/signatures";
import { transformDrone } from "../../src/webhooks/transformers/drone";
import { droneBuild } from "../fixtures/webhooks";

describe("Drone transformer", () => {
  it("transforms a successful build fixture", () => {
    const result = transformDrone({ payload: droneBuild, headers: new Headers() });
    expect(result.title).toContain("#42");
    expect(result.level).toBe("success");
  });

  it("maps failed builds and rejects missing fields", () => {
    expect(
      transformDrone({
        payload: { ...droneBuild, build: { ...droneBuild.build, status: "failure" } },
        headers: new Headers(),
      }).level,
    ).toBe("failed");
    expect(() => transformDrone({ payload: {}, headers: new Headers() })).toThrow();
  });

  it("accepts valid signatures and rejects invalid signatures", async () => {
    const raw = JSON.stringify(droneBuild);
    const signature = await hmacSha256Hex("secret", raw);
    expect(await verifyWebhookSignature("drone", "secret", new Headers({ "X-Drone-Signature": signature }), raw)).toBe(
      true,
    );
    expect(await verifyWebhookSignature("drone", "secret", new Headers({ "X-Drone-Signature": "bad" }), raw)).toBe(
      false,
    );
  });
});
