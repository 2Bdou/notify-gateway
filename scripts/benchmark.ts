import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface BenchmarkSummary {
  p99Ms: number;
  errorRate: number;
  requests: number;
}

export function parseK6Summary(content: string): BenchmarkSummary {
  const data = JSON.parse(content) as {
    metrics: Record<string, { values?: Record<string, number>; count?: number; rate?: number; "p(99)"?: number }>;
  };
  const duration = data.metrics.http_req_duration || {};
  const failed = data.metrics.http_req_failed || {};
  const requests = data.metrics.http_reqs || {};
  return {
    p99Ms: Number(duration.values?.["p(99)"] ?? duration["p(99)"] ?? 0),
    errorRate: Number(failed.values?.rate ?? failed.rate ?? 0),
    requests: Number(requests.values?.count ?? requests.count ?? 0),
  };
}

export function compareBenchmark(baseline: BenchmarkSummary, current: BenchmarkSummary) {
  const deltaPct = baseline.p99Ms ? ((current.p99Ms - baseline.p99Ms) / baseline.p99Ms) * 100 : 0;
  return {
    deltaPct,
    errorDelta: current.errorRate - baseline.errorRate,
    passed: current.p99Ms < 200 && current.errorRate === 0 && deltaPct <= 10,
  };
}

export function main(): void {
  const args = process.argv.slice(2);
  if (args.includes("--generate")) {
    const source = readFileSync("test/performance/notify.k6.js", "utf8");
    const rps = process.env.K6_RPS || "1000";
    const duration = process.env.K6_DURATION || "5m";
    const output = `${source.slice(source.indexOf("export const options"), source.indexOf("const failures")).replace("rate: 1000", `rate: ${rps}`).replace('duration: "5m"', `duration: "${duration}"`)}${source.slice(source.indexOf("const failures"))}`;
    mkdirSync(dirname("reports/notify.generated.k6.js"), { recursive: true });
    writeFileSync("reports/notify.generated.k6.js", output);
    console.log("Generated reports/notify.generated.k6.js");
  } else {
    const currentPath = args[args.indexOf("--current") + 1] || "reports/k6-summary.json";
    const baselinePath = args.includes("--baseline") ? args[args.indexOf("--baseline") + 1] : "";
    const current = parseK6Summary(readFileSync(currentPath, "utf8"));
    const baseline = baselinePath ? parseK6Summary(readFileSync(baselinePath, "utf8")) : current;
    const comparison = compareBenchmark(baseline, current);
    const outputPath = args[args.indexOf("--output") + 1] || "reports/benchmark.md";
    const report = `# Notify Gateway Benchmark\n\n- Requests: ${current.requests}\n- P99: ${current.p99Ms.toFixed(2)}ms\n- Error rate: ${(current.errorRate * 100).toFixed(2)}%\n- P99 delta: ${comparison.deltaPct.toFixed(2)}%\n- Error delta: ${(comparison.errorDelta * 100).toFixed(2)}%\n- Result: ${comparison.passed ? "PASS" : "FAIL"}\n`;
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, report);
    console.log(report);
    if (!comparison.passed) process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
