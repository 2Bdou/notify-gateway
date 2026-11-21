export interface HttpResult {
  status: number;
  body: string;
  headers: Headers;
}

export interface HttpRetryOptions {
  maxAttempts?: number;
  baseMs?: number;
  timeoutMs?: number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class ChannelHttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "ChannelHttpError";
  }
}

export function retryDelayMs(attempt: number, baseMs: number, random: () => number = Math.random): number {
  return baseMs * 2 ** attempt + Math.floor(random() * baseMs);
}

export function parseRetryAfter(headers: Headers, now = Date.now()): number | undefined {
  const resetValue = headers.get("x-ratelimit-reset-after");
  const resetAfter = resetValue === null ? Number.NaN : Number(resetValue);
  if (Number.isFinite(resetAfter) && resetAfter >= 0) return Math.ceil(resetAfter * 1000);
  const value = headers.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now);
}

export async function requestWithRetry(
  url: string,
  init: RequestInit,
  options: HttpRetryOptions = {},
): Promise<HttpResult> {
  const maxAttempts = clampInt(options.maxAttempts, 3, 1, 6);
  const baseMs = clampInt(options.baseMs, 200, 1, 60_000);
  const timeoutMs = clampInt(options.timeoutMs, 8000, 100, 30_000);
  const random = options.random || Math.random;
  const pause = options.sleep || defaultSleep;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await response.text();
      if (response.ok) return { status: response.status, body, headers: response.headers };
      const retryAfterMs = parseRetryAfter(response.headers);
      const error = new ChannelHttpError(httpErrorMessage(response.status, body), response.status, retryAfterMs);
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === maxAttempts - 1) throw error;
      await pause(retryAfterMs ?? retryDelayMs(attempt, baseMs, random));
    } catch (error) {
      if (error instanceof ChannelHttpError || attempt === maxAttempts - 1) throw error;
      await pause(retryDelayMs(attempt, baseMs, random));
    }
  }
  throw new Error("HTTP retry exhausted");
}

export function validateHttpUrl(value: string | undefined, allowHttp = false): string | null {
  if (!value) return "URL 必填";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "URL 格式不正确";
  }
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return "URL 必须使用 HTTPS";
  if (url.username || url.password) return "URL 不能包含用户名或密码";
  if (privateHostname(url.hostname)) return "URL 不能指向本机或私网地址";
  return null;
}

export function privateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  if (
    host.includes(":") &&
    (host === "::1" || host.startsWith("fe80:") || host.startsWith("fc") || host.startsWith("fd"))
  ) {
    return true;
  }
  const parts = host.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a = 0, b = 0] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function jsonRecord(body: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(body);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function configAttempts(value: string | undefined): number {
  return clampInt(value, 3, 1, 6);
}

export function configBaseMs(value: string | undefined): number {
  return clampInt(value, 200, 1, 60_000);
}

function httpErrorMessage(status: number, body: string): string {
  return `HTTP ${status}${body ? `: ${body.slice(0, 400)}` : ""}`;
}

function clampInt(value: number | string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
