import type { ChannelResult, NotifyPayload } from "../types";
import { configAttempts, configBaseMs, errorMessage, jsonRecord, requestWithRetry, validateHttpUrl } from "./http";
import type { ConfigValidation, IntegrationFields } from "./types";

export interface MatrixConfig extends IntegrationFields {
  homeserver?: string;
  accessToken?: string;
  roomId?: string;
  encryption?: string;
  maxAttempts?: string;
  baseMs?: string;
}

export function mockResult(): ChannelResult {
  return { status: "sent", messageId: `mock_matrix_${crypto.randomUUID()}`, mock: true };
}

export function validateConfig(config: IntegrationFields): ConfigValidation {
  const errors: string[] = [];
  const invalid = validateHttpUrl(config.homeserver, true);
  if (invalid) errors.push(`Matrix Homeserver ${invalid}`);
  if (!config.accessToken) errors.push("Matrix Access Token 必填");
  if (!config.roomId) errors.push("Matrix Room ID 必填");
  if (config.roomId && !/^![^:]+:.+$/.test(config.roomId)) errors.push("Matrix Room ID 格式不正确");
  if (config.encryption === "megolm") errors.push("Matrix Megolm 需要设备密钥会话，当前 HTTP 通道不支持明文替代");
  return { ok: errors.length === 0, errors };
}

export function buildMatrixMessage(payload: NotifyPayload): Record<string, unknown> {
  const plain = `${payload.title}\n${payload.content}\n${payload.source} · ${payload.level} · ${payload.data.success}/${payload.data.total} 成功`;
  return {
    msgtype: "m.text",
    body: plain,
    format: "org.matrix.custom.html",
    formatted_body: `<h3>${escapeHtml(payload.title)}</h3><p>${escapeHtml(payload.content)}</p><p><strong>${escapeHtml(payload.source)}</strong> · ${escapeHtml(payload.level)} · ${payload.data.success}/${payload.data.total} 成功</p>`,
  };
}

export async function sendMatrix(config: MatrixConfig, ready: boolean, payload: NotifyPayload): Promise<ChannelResult> {
  if (!ready) return mockResult();
  const txnId = crypto.randomUUID();
  const base = (config.homeserver || "").replace(/\/$/, "");
  const url = `${base}/_matrix/client/v3/rooms/${encodeURIComponent(config.roomId || "")}/send/m.room.message/${txnId}`;
  try {
    const response = await requestWithRetry(
      url,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.accessToken}` },
        body: JSON.stringify(buildMatrixMessage(payload)),
      },
      {
        maxAttempts: configAttempts(config.maxAttempts),
        baseMs: configBaseMs(config.baseMs),
      },
    );
    const data = jsonRecord(response.body);
    return { status: "sent", messageId: typeof data.event_id === "string" ? data.event_id : txnId };
  } catch (error) {
    return { status: "failed", error: errorMessage(error) };
  }
}

export async function getMatrixRoomHistory(config: MatrixConfig, limit = 20): Promise<Record<string, unknown>[]> {
  const base = (config.homeserver || "").replace(/\/$/, "");
  const url = new URL(`${base}/_matrix/client/v3/rooms/${encodeURIComponent(config.roomId || "")}/messages`);
  url.searchParams.set("dir", "b");
  url.searchParams.set("limit", String(Math.min(100, Math.max(1, limit))));
  const response = await requestWithRetry(url.toString(), {
    headers: { Authorization: `Bearer ${config.accessToken}` },
  });
  const data = jsonRecord(response.body);
  if (!Array.isArray(data.chunk)) return [];
  return data.chunk.filter(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item),
  );
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
