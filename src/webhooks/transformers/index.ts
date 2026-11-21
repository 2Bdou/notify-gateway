import type { NotifyPayload } from "../../types";
import type { WebhookProvider, WebhookTransformer, WebhookTransformInput } from "../types";
import { transformArgoCD } from "./argocd";
import { transformCustom } from "./custom";
import { transformDrone } from "./drone";
import { transformGitea } from "./gitea";
import { transformGitHub } from "./github";
import { transformGitLab } from "./gitlab";

export const webhookTransformers: Record<WebhookProvider, WebhookTransformer> = {
  github: transformGitHub,
  gitlab: transformGitLab,
  gitea: transformGitea,
  drone: transformDrone,
  argocd: transformArgoCD,
  custom: transformCustom,
};

export function transformWebhook(provider: WebhookProvider, input: WebhookTransformInput): NotifyPayload {
  return webhookTransformers[provider](input);
}

export function sampleWebhookPayload(provider: WebhookProvider): unknown {
  if (provider === "github" || provider === "gitea") {
    return {
      repository: { full_name: "example/notify" },
      ref: "refs/heads/main",
      commits: [{ id: "abc123" }],
      pusher: { name: "tester", username: "tester" },
      compare: "https://example.com/compare/1",
    };
  }
  if (provider === "gitlab") {
    return {
      project: { path_with_namespace: "example/notify" },
      ref: "refs/heads/main",
      commits: [{}],
      user_name: "tester",
    };
  }
  if (provider === "drone") {
    return {
      repo: { slug: "example/notify" },
      build: { number: 42, status: "success", branch: "main", link: "https://example.com/build/42" },
    };
  }
  if (provider === "argocd") {
    return {
      app: { metadata: { name: "notify" }, status: { health: { status: "Healthy" }, sync: { status: "Synced" } } },
    };
  }
  return { source: "custom", title: "自定义 Webhook 测试", content: "后台测试消息", level: "success" };
}

export { extractJsonPath } from "./shared";
