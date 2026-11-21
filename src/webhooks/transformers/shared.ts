import type { Level, NotifyPayload } from "../../types";
import { defaultChannels, emptyNotifyData } from "../types";

export class WebhookTransformError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookTransformError";
  }
}

export function asRecord(value: unknown, label = "payload"): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new WebhookTransformError(`${label} 必须是对象`);
  return value as Record<string, unknown>;
}

export function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new WebhookTransformError(`缺少字段 ${label}`);
  return value.trim();
}

export function optionalString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function extractJsonPath(payload: unknown, path: string): unknown {
  if (!path || path === "$") return payload;
  if (!path.startsWith("$.")) return undefined;
  const segments = path
    .slice(2)
    .split(".")
    .map((segment) => segment.replace(/\[(\d+)\]$/g, ".$1"))
    .flatMap((segment) => segment.split("."))
    .filter(Boolean);
  let current = payload;
  for (const segment of segments) {
    if (["__proto__", "prototype", "constructor"].includes(segment)) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index)) return undefined;
      current = current[index];
    } else if (current && typeof current === "object") {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
    if (current === undefined) return undefined;
  }
  return current;
}

export function makePayload(input: { source: string; title: string; content: string; level?: Level }): NotifyPayload {
  const level = input.level || "success";
  return {
    source: input.source,
    title: input.title,
    content: input.content,
    level,
    channel: defaultChannels(),
    data: emptyNotifyData(level),
  };
}

export function levelFromStatus(status: string, success: string[], failed: string[]): Level {
  const normalized = status.toLowerCase();
  if (success.includes(normalized)) return "success";
  if (failed.includes(normalized)) return "failed";
  return "partial";
}
