import { hmacSha256Hex, timingSafeEqual } from "../crypto";
import type { WebhookProvider } from "./types";

export async function verifyWebhookSignature(
  provider: WebhookProvider,
  secret: string,
  headers: Headers,
  rawBody: string,
): Promise<boolean> {
  if (!secret) return true;
  if (provider === "gitlab") return secureEqual(headers.get("x-gitlab-token"), secret);
  if (provider === "argocd") {
    return secureEqual(headers.get("x-argo-webhook-token") || headers.get("x-argo-webhook-secret"), secret);
  }
  const signature = await hmacSha256Hex(secret, rawBody);
  if (provider === "github" || provider === "custom") {
    const supplied = headers.get("x-hub-signature-256") || headers.get("x-notify-signature-256");
    return secureEqual(supplied, `sha256=${signature}`);
  }
  if (provider === "gitea") return secureEqual(headers.get("x-gitea-signature"), signature);
  if (provider === "drone") return secureEqual(headers.get("x-drone-signature"), signature);
  return false;
}

function secureEqual(supplied: string | null, expected: string): boolean {
  return Boolean(supplied) && timingSafeEqual((supplied || "").trim(), expected);
}
