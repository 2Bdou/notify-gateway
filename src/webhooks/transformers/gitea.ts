import type { NotifyPayload } from "../../types";
import type { WebhookTransformInput } from "../types";
import { asRecord, makePayload, optionalString, requiredString, WebhookTransformError } from "./shared";

export function transformGitea({ payload, headers }: WebhookTransformInput): NotifyPayload {
  const body = asRecord(payload);
  const event = headers.get("x-gitea-event") || "push";
  if (event === "ping")
    return makePayload({ source: "gitea", title: "Gitea Webhook ping", content: "Gitea ping 接收成功" });
  if (event !== "push") throw new WebhookTransformError(`暂不支持的 Gitea 事件: ${event}`);
  const repository = asRecord(body.repository, "repository");
  const name = requiredString(repository.full_name, "repository.full_name");
  const ref = requiredString(body.ref, "ref").replace(/^refs\/heads\//, "");
  const commits = Array.isArray(body.commits) ? body.commits.length : 0;
  const pusher =
    body.pusher && typeof body.pusher === "object"
      ? optionalString((body.pusher as Record<string, unknown>).username, "unknown")
      : "unknown";
  return makePayload({
    source: "gitea",
    title: `Gitea push · ${name}`,
    content: `分支 ${ref}，${commits} 个提交，推送者 ${pusher}。${optionalString(body.compare)}`,
  });
}
