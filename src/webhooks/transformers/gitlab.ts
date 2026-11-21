import type { NotifyPayload } from "../../types";
import type { WebhookTransformInput } from "../types";
import { asRecord, makePayload, optionalString, requiredString } from "./shared";

export function transformGitLab({ payload, headers }: WebhookTransformInput): NotifyPayload {
  const body = asRecord(payload);
  const event = headers.get("x-gitlab-event") || optionalString(body.object_kind, "push");
  if (!event.toLowerCase().includes("push")) throw new Error(`暂不支持的 GitLab 事件: ${event}`);
  const project = asRecord(body.project, "project");
  const name = requiredString(project.path_with_namespace, "project.path_with_namespace");
  const ref = requiredString(body.ref, "ref").replace(/^refs\/heads\//, "");
  const commits = Array.isArray(body.commits) ? body.commits.length : 0;
  const user = optionalString(body.user_name || body.user_username, "unknown");
  return makePayload({
    source: "gitlab",
    title: `GitLab push · ${name}`,
    content: `分支 ${ref}，${commits} 个提交，推送者 ${user}。`,
  });
}
