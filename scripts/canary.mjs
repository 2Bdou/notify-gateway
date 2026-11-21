import { spawnSync } from "node:child_process";

const args = new Set(process.argv.slice(2));
const checkOnly = args.has("--check-only");
const stageArg = process.argv.find((arg) => arg.startsWith("--stage=")) || process.argv[process.argv.indexOf("--stage") + 1];
const stage = Number(stageArg?.replace("--stage=", "") || 100);
if (!checkOnly && ![10, 50, 100].includes(stage)) throw new Error("Canary stage must be 10, 50 or 100");

function run(command, label) {
  if (!command) return;
  console.log(`${label}: ${command}`);
  const result = spawnSync(command, { stdio: "inherit", shell: true });
  if (result.status !== 0) throw new Error(`${label} failed`);
}

async function errorRate() {
  const url = process.env.METRICS_URL;
  if (!url) return 0;
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Metrics endpoint returned ${response.status}`);
  const text = await response.text();
  try {
    const data = JSON.parse(text);
    return Number(data.error_rate ?? data.errorRate ?? 0) * (Number(data.error_rate ?? data.errorRate ?? 0) <= 1 ? 100 : 1);
  } catch {
    const match = text.match(/(?:error_rate|notify_error_rate)\s+([0-9.]+)/);
    return match ? Number(match[1]) * (Number(match[1]) <= 1 ? 100 : 1) : 0;
  }
}

if (!checkOnly) run(process.env.DEPLOY_COMMAND, `Deploy canary ${stage}%`);
const rate = await errorRate();
console.log(`Current error rate: ${rate}%`);
if (rate > 2) {
  run(process.env.ROLLBACK_COMMAND, `Rollback because error rate ${rate}% exceeds 2%`);
  process.exit(1);
}
