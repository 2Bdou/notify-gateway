import { describe, expect, it } from "vitest";

const pactModule = "@pact-foundation/pact";
const available = await import(pactModule).then(() => true).catch(() => false);

describe.skipIf(!available)("Pact consumer contract", () => {
  it("loads the Pact library for contract verification", async () => {
    const pact = await import(pactModule);
    expect(pact).toBeDefined();
  });
});
