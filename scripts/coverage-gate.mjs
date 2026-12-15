import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const summaryPath = resolve("coverage/coverage-summary.json");
const summary = JSON.parse(readFileSync(summaryPath, "utf8"));
const failures = [];
if (summary.total.lines.pct < 90) failures.push(`total line coverage ${summary.total.lines.pct}% < 90%`);
const critical = [
  "src/channels/",
  "src/template/",
  "src/scheduler/",
  "src/webhooks/",
  "src/auth/team.ts",
  "src/metrics/",
];
for (const [file, metrics] of Object.entries(summary)) {
  if (file === "total") continue;
  if (critical.some((prefix) => file.includes(prefix)) && metrics.lines.pct < 100) {
    failures.push(`${file} line coverage ${metrics.lines.pct}% < 100%`);
  }
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Coverage gate passed: ${summary.total.lines.pct}% lines`);
