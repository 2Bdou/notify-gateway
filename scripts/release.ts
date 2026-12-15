import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function nextVersion(version: string, bump: string): string {
  const parts = version.split(".").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part))) throw new Error(`Invalid semver: ${version}`);
  const [major = 0, minor = 0, patch = 0] = parts;
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

export function main(): void {
  const [bump = "patch", ...flags] = process.argv.slice(2);
  if (!["patch", "minor", "major"].includes(bump)) throw new Error("Usage: npm run release -- patch|minor|major [--execute]");
  const execute = flags.includes("--execute");
  const current = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const next = nextVersion(current.version, bump);
  const log = execFileSync("git", ["log", "--pretty=format:%s", "--no-merges", "-30"], { encoding: "utf8" });
  const changelog = `# v${next}\n\n${log}\n`;
  console.log(`Current ${current.version}, next ${next}\n${changelog}`);
  if (execute) {
    execFileSync("npm", ["version", bump, "--no-git-tag-version"], { stdio: "inherit" });
    writeFileSync("CHANGELOG.md", changelog);
    execFileSync("git", ["add", "package.json", "package-lock.json", "CHANGELOG.md"], { stdio: "inherit" });
    execFileSync("git", ["commit", "-m", `chore(release): v${next}`], { stdio: "inherit" });
    execFileSync("git", ["tag", `v${next}`], { stdio: "inherit" });
    execFileSync("gh", ["release", "create", `v${next}`, "--title", `v${next}`, "--notes-file", "CHANGELOG.md"], {
      stdio: "inherit",
    });
    const image = process.env.RELEASE_IMAGE || `ghcr.io/2bdou/notify-gateway:${next}`;
    execFileSync(
      "docker",
      ["buildx", "build", "--platform", "linux/amd64,linux/arm64", "--push", "-t", image, "."],
      { stdio: "inherit" },
    );
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
