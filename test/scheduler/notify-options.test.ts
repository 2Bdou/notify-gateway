import { describe, expect, it } from "vitest";
import { parseScheduleOptions } from "../../src/notify";

describe("notify schedule options", () => {
  it("parses batch mode and runAt", () => {
    expect(parseScheduleOptions({ batch: true })).toEqual({ batch: true, runAt: null });
    expect(parseScheduleOptions({ mode: "batch" }).batch).toBe(true);
    const runAt = new Date(Date.now() + 60_000).toISOString();
    expect(parseScheduleOptions({ runAt }).runAt?.toISOString()).toBe(runAt);
    expect(parseScheduleOptions({}).runAt).toBeNull();
  });

  it("rejects invalid, combined and far-future options", () => {
    expect(() => parseScheduleOptions({ runAt: "invalid" })).toThrow("valid date");
    expect(() => parseScheduleOptions({ batch: true, runAt: new Date().toISOString() })).toThrow(
      "cannot be used together",
    );
    const farFuture = new Date(Date.now() + 31 * 24 * 60 * 60 * 1000).toISOString();
    expect(() => parseScheduleOptions({ runAt: farFuture })).toThrow("within 30 days");
  });
});
