import type { TelegramConfig } from "../settings";
import type { ChannelResult, NotifyPayload } from "../types";
import { withRetry } from "../rate-limit";
import { telegramText } from "./format";
import type { ConfigValidation } from "./types";

export function mockResult(): ChannelResult {
  return {
    status: "sent",
    messageId: `mock_tg_${crypto.randomUUID()}`,
    mock: true,
  };
}

export function validateConfig(telegram: TelegramConfig): ConfigValidation {
  const errors: string[] = [];
  if (!telegram.botToken) errors.push("Telegram Bot Token 必填");
  if (!telegram.chatId) errors.push("Telegram Chat ID 必填");
  if (telegram.chatId && !/^-?\d{1,20}$/.test(telegram.chatId)) errors.push("Telegram Chat ID 格式不正确");
  return { ok: errors.length === 0, errors };
}

export async function sendTelegram(
  telegram: TelegramConfig,
  ready: boolean,
  payload: NotifyPayload,
): Promise<ChannelResult> {
  if (!ready) return mockResult();

  return withRetry(async () => {
    const url = `https://api.telegram.org/bot${telegram.botToken}/sendMessage`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: telegram.chatId,
        text: payload.rendered?.format === "text" ? payload.rendered.content : telegramText(payload),
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json()) as { ok?: boolean; result?: { message_id?: number }; description?: string };
    if (!res.ok || !body.ok) {
      throw new Error(body.description || `Telegram HTTP ${res.status}`);
    }
    return { status: "sent" as const, messageId: String(body.result?.message_id ?? "") };
  }).catch((err: unknown) => ({
    status: "failed" as const,
    error: err instanceof Error ? err.message : String(err),
  }));
}
