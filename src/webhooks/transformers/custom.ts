import type { Level, NotifyPayload } from "../../types";
import type { WebhookTransformInput } from "../types";
import { asRecord, makePayload, optionalString, requiredString, WebhookTransformError } from "./shared";

export function transformCustom({ payload }: WebhookTransformInput): NotifyPayload {
  const body = asRecord(payload);
  const title = requiredString(body.title, "title");
  const content = requiredString(body.content, "content");
  const source = optionalString(body.source, "custom");
  const level = optionalString(body.level, "success");
  if (!["success", "partial", "failed", "summary"].includes(level)) throw new WebhookTransformError("level 值无效");
  return makePayload({ source, title, content, level: level as Level });
}
