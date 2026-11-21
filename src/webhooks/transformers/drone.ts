import type { NotifyPayload } from "../../types";
import type { WebhookTransformInput } from "../types";
import { asRecord, levelFromStatus, makePayload, optionalString, requiredString } from "./shared";

export function transformDrone({ payload }: WebhookTransformInput): NotifyPayload {
  const body = asRecord(payload);
  const repo = asRecord(body.repo, "repo");
  const build = asRecord(body.build, "build");
  const name = requiredString(repo.slug, "repo.slug");
  const status = requiredString(build.status, "build.status");
  const number = requiredString(String(build.number ?? ""), "build.number");
  const branch = optionalString(build.branch, "unknown");
  const level = levelFromStatus(status, ["success"], ["failure", "failed", "error", "killed"]);
  return makePayload({
    source: "drone",
    title: `Drone #${number} ${status} · ${name}`,
    content: `分支 ${branch}，构建状态 ${status}。${optionalString(build.link)}`,
    level,
  });
}
