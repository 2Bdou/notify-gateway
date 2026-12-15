import type { NotifyPayload } from "../../types";
import type { WebhookTransformInput } from "../types";
import { asRecord, makePayload, optionalString, requiredString, WebhookTransformError } from "./shared";

export function transformGitHub({ payload, headers }: WebhookTransformInput): NotifyPayload {
  const body = asRecord(payload);
  const event = headers.get("x-github-event") || "push";
  if (event === "ping") {
    return makePayload({
      source: "github",
      title: "GitHub Webhook ping",
      content: optionalString(body.zen, "GitHub ping 接收成功"),
    });
  }
  if (event !== "push") throw new WebhookTransformError(`暂不支持的 GitHub 事件: ${event}`);
  const repository = asRecord(body.repository, "repository");
  const name = requiredString(repository.full_name, "repository.full_name");
  const commits = Array.isArray(body.commits) ? body.commits.length : 0;
  const ref = optionalString(body.ref, "unknown").replace(/^refs\/heads\//, "");
  const pusher =
    body.pusher && typeof body.pusher === "object"
      ? optionalString((body.pusher as Record<string, unknown>).name, "unknown")
      : "unknown";
  return makePayload({
    source: "github",
    title: `GitHub push · ${name}`,
    content: `分支 ${ref}，${commits} 个提交，推送者 ${pusher}。${optionalString(body.compare)}`,
  });
}
