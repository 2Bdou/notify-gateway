import type { NotifyPayload } from "../../types";
import type { WebhookTransformInput } from "../types";
import { asRecord, levelFromStatus, makePayload, requiredString } from "./shared";

export function transformArgoCD({ payload }: WebhookTransformInput): NotifyPayload {
  const body = asRecord(payload);
  const app = asRecord(body.app, "app");
  const metadata = asRecord(app.metadata, "app.metadata");
  const status = asRecord(app.status, "app.status");
  const health = asRecord(status.health, "app.status.health");
  const sync = asRecord(status.sync, "app.status.sync");
  const name = requiredString(metadata.name, "app.metadata.name");
  const healthStatus = requiredString(health.status, "app.status.health.status");
  const syncStatus = requiredString(sync.status, "app.status.sync.status");
  const level = levelFromStatus(healthStatus, ["healthy"], ["degraded", "missing"]);
  return makePayload({
    source: "argocd",
    title: `ArgoCD ${healthStatus} · ${name}`,
    content: `应用 ${name}：健康状态 ${healthStatus}，同步状态 ${syncStatus}。`,
    level,
  });
}
