import { describe, expect, it } from "vitest";
import { compareBenchmark, parseK6Summary } from "../../scripts/benchmark";
import { nextMigrationNumber, withTransaction } from "../../scripts/migrate";
import { nextVersion } from "../../scripts/release";

describe("operations scripts", () => {
  it("computes semantic versions", () => {
    expect(nextVersion("1.2.3", "patch")).toBe("1.2.4");
    expect(nextVersion("1.2.3", "minor")).toBe("1.3.0");
    expect(nextVersion("1.2.3", "major")).toBe("2.0.0");
    expect(() => nextVersion("invalid", "patch")).toThrow("Invalid semver");
  });

  it("parses k6 summaries and compares regressions", () => {
    const summary = parseK6Summary(
      JSON.stringify({
        metrics: {
          http_req_duration: { values: { "p(99)": 150 } },
          http_req_failed: { values: { rate: 0 } },
          http_reqs: { values: { count: 1000 } },
        },
      }),
    );
    expect(summary).toEqual({ p99Ms: 150, errorRate: 0, requests: 1000 });
    expect(compareBenchmark({ p99Ms: 140, errorRate: 0, requests: 900 }, summary).passed).toBe(true);
    expect(compareBenchmark({ p99Ms: 100, errorRate: 0, requests: 900 }, { ...summary, p99Ms: 250 }).passed).toBe(false);
  });

  it("wraps fixes in transactions and allocates migration numbers", () => {
    expect(withTransaction("SELECT 1;")).toBe("BEGIN IMMEDIATE;\nSELECT 1;\nCOMMIT;\n");
    expect(nextMigrationNumber(["0001_init.sql", "0006_metrics.sql"])).toBe("0007");
    expect(nextMigrationNumber([])).toBe("0001");
  });
});
