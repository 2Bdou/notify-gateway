import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MIGRATIONS = resolve("migrations");

export function withTransaction(sql: string): string {
  return `BEGIN IMMEDIATE;\n${sql.trim()}\nCOMMIT;\n`;
}

export function nextMigrationNumber(files: string[]): string {
  const maximum = files.reduce((current, file) => {
    const match = file.match(/^(\d{4})_/);
    return match ? Math.max(current, Number(match[1])) : current;
  }, 0);
  return String(maximum + 1).padStart(4, "0");
}

function execute(args: string[]): void {
  execFileSync("npx", ["--no-install", "wrangler", ...args], { stdio: "inherit" });
}

function remoteArgs(remote: boolean): string[] {
  return remote ? ["--remote"] : ["--local"];
}

export function main(): void {
  const [command = "apply", ...args] = process.argv.slice(2);
  const remote = args.includes("--remote");
  if (command === "generate") {
    const name = args[0];
    if (!name || !/^[a-z0-9_]+$/.test(name)) throw new Error("Usage: npm run migrate -- generate descriptive_name");
    const number = nextMigrationNumber(readdirSync(MIGRATIONS));
    mkdirSync(resolve(MIGRATIONS, "rollbacks"), { recursive: true });
    writeFileSync(resolve(MIGRATIONS, `${number}_${name}.sql`), withTransaction("SELECT 1;"));
    writeFileSync(resolve(MIGRATIONS, "rollbacks", `${number}_${name}.sql`), withTransaction("SELECT 1;"));
    console.log(`Created migration ${number}_${name}`);
  } else if (command === "apply") {
    execute(["d1", "migrations", "apply", "notify-tasks", ...remoteArgs(remote)]);
  } else if (command === "rollback") {
    const number = args[0];
    if (!number) throw new Error("Usage: npm run migrate -- rollback 0007 [--remote]");
    const rollback = resolve(MIGRATIONS, "rollbacks", `${number}.sql`);
    const sql = readFileSync(rollback, "utf8");
    const temporary = resolve(MIGRATIONS, "rollbacks", `${number}.transaction.sql`);
    writeFileSync(temporary, withTransaction(sql));
    execute(["d1", "execute", "notify-tasks", ...remoteArgs(remote), `--file=${temporary}`]);
  } else if (command === "fix") {
    const temporary = resolve(MIGRATIONS, "team-default-fix.sql");
    const sql = `INSERT OR IGNORE INTO teams (id, name, slug, owner_email) VALUES ('team_default', '默认团队', 'default', '');\nUPDATE projects SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';\nUPDATE tasks SET team_id = 'team_default' WHERE team_id IS NULL OR team_id = '';`;
    writeFileSync(temporary, withTransaction(sql));
    execute(["d1", "execute", "notify-tasks", ...remoteArgs(remote), `--file=${temporary}`]);
  } else {
    throw new Error(`Unknown migrate command: ${command}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
